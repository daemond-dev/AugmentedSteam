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
    import {getLoadError} from "@Content/Modules/Market/loadError";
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

    let promise: Promise<void>|null = $state(null);
    let totals: TotalsByCurrency|null = $state.raw(null);
    let progress: {loaded: number, available: number}|null = $state.raw(null);

    let abortController: AbortController|null = null; // of the load that's running
    let node = $state() as HTMLElement;

    // Usually only one, unless the currency of the wallet was changed
    const rows = $derived.by(() => {
        const entries = Object.entries(totals ?? {});
        return entries.length > 0
            ? entries.sort(([, a], [, b]) => (b.buyEvents + b.sellEvents) - (a.buyEvents + a.sellEvents))
            : [[CurrencyManager.storeCurrency, {buyEvents: 0, buyTotal: 0, sellEvents: 0, sellTotal: 0}] as const];
    });

    async function load(maxPages?: number): Promise<void> {
        const {signal} = abortController = new AbortController();
        progress = null;
        try {
            const result = await MarketHistory.load(
                steamId,
                signal,
                (loaded, available) => progress = {loaded, available},
                maxPages
            );
            if (result) {
                totals = result;
                // @ts-expect-error
                await LocalStorage.remove("market_stats2", "market_stats3"); // old entries, remove after some time
            } else {
                totals = null;
                promise = null;
            }
        } catch (e) {
            if (signal.aborted) {
                promise = null; // the button to load the rest is back, or the totals from before
                return;
            }
            console.error(e);
            throw e;
        }
    }

    function onload(): void {
        promise = load();
    }

    function stop(): void {
        abortController?.abort();
    }

    onMount(() => {
        // What's saved is shown without a request. Newer sales and purchases are added on a click, or by themselves with the option.
        MarketHistory.getSaved(steamId).then(saved => {
            if (saved?.isComplete && !promise) {
                totals = saved.totals;
                if (loadOnMount) {
                    promise = load(MaxAutomaticPages);
                }
            }
        });
        return stop; // what's loaded by then is saved
    });

    export function isMounted(): boolean {
        return node?.isConnected ?? true; // not set until the first render
    }
</script>


<section bind:this={node}>
    <header>
        {L(__market_marketTransactions)}

        {#if !promise && totals}
            <SmallSteamButton onclick={() => promise = load()}>Update</SmallSteamButton>
        {:else if promise}
            {#await promise}
                <div role="status">
                    {L(__loading)}
                    {#if progress}
                        {progress.loaded.toLocaleString("en-US")} of {progress.available.toLocaleString("en-US")}
                    {/if}
                    <img src="https://community.cloudflare.steamstatic.com/public/images/login/throbber.gif" alt="">
                    <SmallSteamButton onclick={stop}>Stop</SmallSteamButton>
                </div>
            {:then _}
                <!-- none -->
            {:catch e}
                <div class="error" role="alert">
                    {getLoadError(e, "Couldn't load your market history. Try again in a minute.")}
                    What's already loaded is saved.

                    <SmallSteamButton onclick={onload}>
                        {L(__retry)}
                    </SmallSteamButton>
                </div>
            {/await}
        {/if}
    </header>

    {#if !promise && !totals}
        <div>
            <LargeSteamButton onclick={onload}>{L(__market_loadMarketStats)}</LargeSteamButton>
            <p>Loads 50 transactions every 2 seconds. You can stop and load the rest later.</p>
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

    p {
        color: var(--color-text-body-body);
        font-size: var(--text-size-4);
        margin: var(--spacing-1) 0 0;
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