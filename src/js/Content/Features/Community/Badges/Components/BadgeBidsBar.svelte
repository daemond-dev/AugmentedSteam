<script lang="ts">
    import {onMount} from "svelte";
    import type {BidsSummary} from "@Content/Features/Community/Badges/FBadgeBids";
    import BuyOrders from "@Content/Modules/Market/BuyOrders";
    import CardValues from "@Content/Modules/Market/CardValues";
    import MarketBids, {ItemNotFoundError} from "@Content/Modules/Market/MarketBids";
    import {BulkDelay, RateLimitError} from "@Content/Modules/Market/SteamQueue";
    import {formatAge} from "@Content/Modules/Market/age";
    import {getLoadError} from "@Content/Modules/Market/loadError";
    import SmallSteamButton from "@Content/Steam/SmallSteamButton.svelte";

    interface Props {
        steamId: string,
        refresh: (useLatest: boolean) => Promise<BidsSummary>,
        onchange: (handler: () => void) => void, // more badges on the page, or other ones that are closed
        onloaded: () => void // after a click, not after every refresh
    }

    let {steamId, refresh, onchange, onloaded}: Props = $props();

    const CommunityAppid = 753;
    const MaxTimeout = 60 * 60 * 1000;

    let summary: BidsSummary|null = $state.raw(null);
    let progress: string|null = $state(null);
    let error: string|null = $state(null);
    let notFound: Set<string> = $state.raw(new Set()); // Steam has no bids for these, asking again changes nothing
    let abort: AbortController|null = null;
    let timer: ReturnType<typeof setTimeout>|undefined;
    let running: Promise<void>|null = null;
    let isOutdated = false;

    const unchecked = $derived.by(() => summary?.unchecked.filter(hash => !notFound.has(hash)) ?? []);
    const nameBatches = $derived.by(() => CardValues.getBatches(summary?.unnamed ?? []));

    function getButtonText(what: string, requests: number): string {
        const minutes = Math.round(requests * BulkDelay / 60_000);
        return `${what} (${requests} ${requests === 1 ? "request" : "requests"}${minutes < 2 ? "" : `, about ${minutes} minutes`})`;
    }

    /** One at a time. What changes during one is in the next, however many times it was asked for. */
    function update(useLatest: boolean = false): Promise<void> {
        isOutdated = true;
        running ??= (async () => {
            try {
                while (isOutdated) {
                    isOutdated = false;
                    summary = await refresh(useLatest);
                }
                clearTimeout(timer);
                if (summary && Number.isFinite(summary.changesAt)) {
                    timer = setTimeout(update, Math.min(MaxTimeout, Math.max(1000, summary.changesAt - Date.now())));
                }
            } catch (e) {
                console.error(e);
            } finally {
                running = null;
            }
        })();
        return running;
    }

    /** @param load Gets the signal that stops it. Whatever it loaded before that is saved already. */
    async function run(load: (signal: AbortSignal) => Promise<void>, message: string, useLatest: boolean = false): Promise<void> {
        const controller = new AbortController();
        const {signal} = controller;
        abort = controller;
        error = null;
        try {
            await load(signal);
        } catch (e) {
            useLatest = false;
            if (e instanceof RateLimitError || !signal.aborted) {
                console.error(e);
                error = getLoadError(e, message);
            }
        }
        await running;
        await update(useLatest);
        progress = null;
        abort = null;
        onloaded();
    }

    function loadOrders(): Promise<void> {
        progress = "Loading your buy orders";
        return run(async signal => {
            await BuyOrders.getSavedOrFetch(steamId, undefined, {signal});
        }, "Couldn't load your buy orders. Wait a minute, then try again.", true);
    }

    function loadNames(): Promise<void> {
        const batches = nameBatches;
        return run(async signal => {
            for (const [i, games] of batches.entries()) {
                signal.throwIfAborted();
                progress = `Checking which bids are for cards, request ${i + 1} of ${batches.length}`;
                await CardValues.load(games, {delay: BulkDelay, signal});
                await update();
            }
        }, "Couldn't check which bids are for cards. Wait a minute, then try again.");
    }

    function checkBids(): Promise<void> {
        const hashes = unchecked;
        return run(async signal => {
            for (const [i, hash] of hashes.entries()) {
                signal.throwIfAborted();
                progress = `Checking bids, request ${i + 1} of ${hashes.length}`;
                try {
                    await MarketBids.getSavedOrFetch(CommunityAppid, hash, undefined, {delay: BulkDelay, signal});
                } catch (e) {
                    if (!(e instanceof ItemNotFoundError)) {
                        throw e;
                    }
                    notFound = new Set([...notFound, hash]);
                }
                await update();
            }
        }, "Couldn't check all bids. Wait a minute, then try again.");
    }

    function stop(): void {
        abort?.abort();
        progress = "Stopping";
    }

    onMount(() => {
        const onvisible = () => {
            if (document.visibilityState === "visible") {
                update();
            }
        };
        update();
        onchange(() => update());
        document.addEventListener("visibilitychange", onvisible); // other tabs save orders and bids too
        return () => {
            clearTimeout(timer);
            document.removeEventListener("visibilitychange", onvisible);
        };
    });
</script>


{#if summary?.hasBadges}
    <div class="bar as-badge-bids">
        {#if progress}
            <span role="status">{progress}</span>
            <SmallSteamButton onclick={stop}>Stop</SmallSteamButton>
        {:else if !summary.isCurrent}
            <SmallSteamButton onclick={loadOrders}>{getButtonText("Load buy orders", summary.orderRequests ?? 1)}</SmallSteamButton>
            <span>
                {#if summary.ordersAt}
                    Your buy orders were loaded {formatAge(summary.ordersAt, Date.now())}, too long ago to show how your bids stand.
                {:else}
                    Shows on each badge how your bids on the missing cards stand. More than 50 orders take one request for every 50.
                {/if}
            </span>
        {:else}
            {#if summary.outbid > 0}
                <span>You're outbid on {summary.outbid} {summary.outbid === 1 ? "badge" : "badges"} on this page.</span>
            {:else if summary.bids > 0}
                <span>None of your bids on this page are known to be outbid.</span>
            {/if}
            {#if unchecked.length > 0}
                <SmallSteamButton onclick={checkBids}>{getButtonText("Check bids", unchecked.length)}</SmallSteamButton>
            {/if}
            {#if nameBatches.length > 0}
                <SmallSteamButton onclick={loadNames}>{getButtonText("Check which bids are for cards", nameBatches.length)}</SmallSteamButton>
            {/if}
            {#if summary.unmatched > 0}
                <span>
                    {#if summary.hasItems}
                        On {summary.unmatched} {summary.unmatched === 1 ? "badge" : "badges"} your saved items don't match the cards shown. To see how those bids stand, open one of them and load your items there.
                    {:else}
                        Your items aren't saved, so it isn't known which bids are for missing cards. Open a badge and load your items there.
                    {/if}
                </span>
            {/if}
        {/if}
        {#if error}
            <span role="alert">{error}</span>
        {/if}
    </div>
{/if}


<style>
    .bar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px 12px;
        clear: both;
        margin: 8px 0;
        font-size: 13px;
        color: #c6d4df;

        &:empty {
            display: none;
        }
    }

    [role="alert"] {
        color: #ff9c8f;
    }
</style>
