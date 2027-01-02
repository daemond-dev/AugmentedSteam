<script lang="ts">
    import {L} from "@Core/Localization/Localization";
    import {
        __loading,
        __market_earned, __market_inEvents, __market_loadMarketStats, __market_marketTransactions,
        __market_netGain, __market_netSpent, __market_spent,
        __retry
    } from "@Strings/_strings";
    import LocalStorage from "@Core/Storage/LocalStorage";
    import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
    import Price from "@Content/Modules/Currency/Price";
    import MarketHistory, {type TotalsByCurrency} from "@Content/Modules/Market/MarketHistory";
    import {formatAge, isOld} from "@Content/Modules/Market/age";
    import JobFollower from "@Content/Modules/LoadJobs/JobFollower.svelte";
    import {onMount} from "svelte";
    import LargeSteamButton from "@Content/Steam/LargeSteamButton.svelte";
    import SmallSteamButton from "@Content/Steam/SmallSteamButton.svelte";

    // New events since the last visit, more than this is only loaded when the user asks for it
    const MaxAutomaticPages = 5;

    interface Props {
        steamId: string,
        loadOnMount?: boolean
    }

    let { steamId, loadOnMount = false }: Props = $props();

    let totals: TotalsByCurrency|null = $state.raw(null);
    let loadedAt: number|null = $state(null);
    let node = $state() as HTMLElement;

    // Usually only one, unless the currency of the wallet was changed
    const rows = $derived.by(() => {
        const entries = Object.entries(totals ?? {});
        return entries.length > 0
            ? entries.sort(([, a], [, b]) => (b.buyEvents + b.sellEvents) - (a.buyEvents + a.sellEvents))
            : [[CurrencyManager.storeCurrency, {buyEvents: 0, buyTotal: 0, sellEvents: 0, sellTotal: 0}] as const];
    });

    const follower = new JobFollower({
        sources: ["history"],
        onchange: showSaved,
        // @ts-expect-error
        onend: () => LocalStorage.remove("market_stats2", "market_stats3"), // old entries, remove after some time
        getFailure: () => "Couldn't load your market history. Try again in a minute."
    });
    const message = $derived(follower.limit ?? follower.error);

    async function showSaved(): Promise<void> {
        const saved = await MarketHistory.getSaved(steamId);
        if (saved?.isComplete) {
            totals = saved.totals;
            loadedAt = saved.loadedAt ?? null;
        }
    }

    function load(maxPages?: number): void {
        follower.start({source: "history", what: "market history"}, () => [{type: "history", maxPages}]);
    }

    onMount(async() => {
        // What's saved is shown without a request. Newer sales and purchases are added on a click, or by themselves with the option.
        await showSaved();
        if (totals && loadOnMount) {
            load(MaxAutomaticPages);
        }
    });

    export function isMounted(): boolean {
        return node?.isConnected ?? true; // not set until the first render
    }
</script>


<section bind:this={node}>
    <header>
        {L(__market_marketTransactions)}

        {#if follower.isLoading}
            <div role="status" {@attach follower.control}>
                {follower.progress ?? L(__loading)}
                <img src="https://community.cloudflare.steamstatic.com/public/images/login/throbber.gif" alt="">
                <SmallSteamButton onclick={() => follower.stop()}>Stop</SmallSteamButton>
            </div>
        {:else if message}
            <div class="error" role="alert">
                {message}
                What's already loaded is saved.

                <SmallSteamButton onclick={() => load()}>
                    {L(__retry)}
                </SmallSteamButton>
            </div>
        {:else if totals}
            <div>
                {#if loadedAt !== null}Loaded {isOld(loadedAt, Date.now(), 60 * 1000) ? formatAge(loadedAt, Date.now()) : "just now"}{/if}
                <SmallSteamButton onclick={() => load()}>Update (1 request for every 50)</SmallSteamButton>
            </div>
        {/if}
    </header>

    {#if !totals && !follower.isLoading && !message}
        <div>
            <LargeSteamButton onclick={() => load()}>{L(__market_loadMarketStats)} (1 request for every 50)</LargeSteamButton>
        </div>
    {:else if totals}
        {#each rows as [currency, {buyEvents, buyTotal, sellEvents, sellTotal}] (currency)}
            <ul>
                <li>
                    {new Price(sellTotal / 100, currency)}
                    <div>
                        {L(__market_earned)}
                        {#if sellEvents > 0}
                            <span>({L(__market_inEvents, {count: sellEvents})})</span>
                        {/if}
                    </div>
                </li>

                <li>
                    {new Price(buyTotal / 100, currency)}
                    <div>
                        {L(__market_spent)}
                        {#if buyEvents > 0}
                            <span>({L(__market_inEvents, {count: buyEvents})})</span>
                        {/if}
                    </div>
                </li>

                <li class={{
                        profit: sellTotal >= buyTotal,
                        deficit: sellTotal < buyTotal
                    }}>
                    {#if sellTotal >= buyTotal}+{:else}-{/if}<!--
                    -->{new Price(Math.abs(sellTotal - buyTotal) / 100, currency)}
                    <div>{L(sellTotal >= buyTotal ? __market_netGain : __market_netSpent)}</div>
                </li>
            </ul>
        {/each}
    {/if}
</section>


<style>
    section {
        width: var(--store-page-width);
        max-width: 100%;
        box-sizing: border-box;
        background: rgb(from var(--color-dull-1) r g b / 20%);
        padding: var(--spacing-5);
        margin: var(--spacing-3) auto;
    }

    header {
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
        box-sizing: border-box;
        color: var(--color-text-body-title);
        font-size: var(--text-size-4);
        line-height: var(--line-height-4);
        letter-spacing: var(--letter-spacing-4);
        margin-bottom: var(--spacing-1);

        & div {
            color: var(--color-text-body-body);
        }

        & img {
            height: 1em;
        }
    }

    ul + ul {
        margin-top: var(--spacing-3);
    }

    ul {
        display: flex;
        justify-content: flex-start;
        gap: var(--spacing-8);
        padding: 0;
        margin: 0;
        list-style-type: none;

        & li {
            padding: 0;
            margin: 0;
            font-size: var(--text-size-8);
            line-height: 1.15;

            &.profit {
                color: var(--as-success);
            }
            &.deficit {
                color: var(--as-error);
            }
        }

        & div {
            font-size: var(--text-size-4);
        }
    }

    /* A phone: the three numbers next to each other in a smaller size, on a second row if they still don't fit */
    @media (max-width: 500px) {
        section {
            padding: var(--spacing-3, 12px);
        }

        ul {
            flex-wrap: wrap;
            gap: var(--spacing-2, 8px) var(--spacing-5, 24px);

            & li {
                font-size: var(--text-size-6, 20px);
            }

            & div {
                font-size: var(--text-size-3, 12px);
            }
        }
    }
</style>