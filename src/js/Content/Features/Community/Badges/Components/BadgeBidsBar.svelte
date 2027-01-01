<script lang="ts">
    import {onMount} from "svelte";
    import type {BidsSummary, TimeRange} from "@Content/Features/Community/Badges/FBadgeBids";
    import {getLoadItemsText} from "@Content/Modules/Community/itemsLoad";
    import BuyOrders from "@Content/Modules/Market/BuyOrders";
    import CardValues, {type CardGame} from "@Content/Modules/Market/CardValues";
    import MarketBids, {ItemNotFoundError} from "@Content/Modules/Market/MarketBids";
    import {BulkDelay, RateLimitError} from "@Content/Modules/Market/SteamQueue";
    import {formatAge, isOld} from "@Content/Modules/Market/age";
    import {getLoadError} from "@Content/Modules/Market/loadError";

    interface Props {
        steamId: string,
        refresh: (useLatest: boolean) => Promise<BidsSummary>,
        loadPages: () => Promise<void>, // the ones with unfinished badges, throws with a message for the user
        loadItems: () => Promise<void>, // throws with a message for the user
        onchange: (handler: () => void) => void, // more badges on the page, or other ones that are closed
        onloaded: () => void // after a click, or once the rows that were added have their costs and outlines
    }

    let {steamId, refresh, loadPages, loadItems, onchange, onloaded}: Props = $props();

    const CommunityAppid = 753;
    const MaxTimeout = 60 * 60 * 1000;
    const Minute = 60 * 1000;

    let summary: BidsSummary|null = $state.raw(null);
    let now: number = $state(Date.now()); // for the ages
    let progress: string|null = $state(null);
    let error: string|null = $state(null);
    let canStop: boolean = $state(true);
    // Steam has no bids for these, or has them in another currency than the order. Asking again changes nothing.
    let useless: Set<string> = $state.raw(new Set());
    let abort: AbortController|null = null;
    let timer: ReturnType<typeof setTimeout>|undefined;
    let running: Promise<void>|null = null;
    let isOutdated = false;

    const unchecked = $derived.by(() => summary?.unchecked.filter(({marketHash}) => !useless.has(marketHash)) ?? []);
    const incomparable = $derived.by(() => summary?.unchecked.filter(({marketHash}) => useless.has(marketHash)).length ?? 0);
    const nameBatches = $derived.by(() => CardValues.getBatches(summary?.unnamed ?? []));
    const priced = $derived.by(() => summary?.unpriced.length ? summary.unpriced : summary?.outdatedPrices ?? []);
    const priceBatches = $derived.by(() => CardValues.getBatches(priced));
    // Items loaded after a badge can have cards it doesn't count yet. Loading them again changes nothing.
    const canLoadItems = $derived.by(() => summary !== null && (summary.outdated > 0 || summary.unmatched > summary.unmatchedByAge));

    function getButtonText(what: string, requests: number): string {
        const minutes = Math.round(requests * BulkDelay / 60_000);
        return `${what} (${requests} ${requests === 1 ? "request" : "requests"}${minutes < 2 ? "" : `, about ${minutes} minutes`})`;
    }

    function count(badges: number): string {
        return `${badges} ${badges === 1 ? "badge" : "badges"}`;
    }

    // One short line each. On a phone everything in this bar has to fit above the list.
    function getBidsText({outbid, maybeOutbid}: BidsSummary): string {
        if (outbid > 0) {
            return `Outbid on ${count(outbid)} on this page${maybeOutbid > 0 ? `, maybe on ${maybeOutbid} more` : ""}`;
        }
        return maybeOutbid > 0
            ? `Outbid on ${count(maybeOutbid)}, maybe for cards you don't need`
            : "No bids known to be outbid";
    }

    /** The last load when everything is current. Otherwise the oldest one, which is why there's a button. */
    function getAge({oldest, newest}: TimeRange, isCurrent: boolean): string {
        const time = isCurrent ? newest : oldest;
        return now - time < Minute ? "just now" : formatAge(time, now);
    }

    // Not when this page has badges that came after it
    const allCosts = $derived.by(() => summary?.unpriced.length ? null : summary?.allCosts ?? null);
    const areAllCurrent = $derived.by(() => allCosts !== null && !isOld(allCosts.oldest, now));

    const timesText = $derived.by(() => {
        const bids = summary?.isCurrent && summary.bidsAt && `bids checked ${getAge(summary.bidsAt, unchecked.length === 0)}`;
        const costs = allCosts && areAllCurrent
            ? `costs for all unfinished badges updated ${getAge(allCosts, true)}`
            : summary?.costsAt && `costs updated ${getAge(summary.costsAt, priced.length === 0)}`;
        const text = [bids, costs].filter(part => part).join(", ");
        return text.charAt(0).toUpperCase() + text.slice(1);
    });

    function getItemsText({unmatched, outdated, itemsAt, areItemsTooMany}: BidsSummary): string {
        const badges = count(unmatched + outdated);
        if (!canLoadItems) {
            return `Reload this page to match ${badges} with your items.`;
        }
        if (itemsAt !== null) {
            return `${badges} ${unmatched + outdated === 1 ? "needs" : "need"} newer items than yours from ${formatAge(itemsAt, Date.now())}.`;
        }
        return areItemsTooMany
            ? `Your items were too many to save. Load them to see the bids and costs of ${badges} until you leave this page.`
            : `Load your items to see the bids and costs of ${badges}.`;
    }

    const hasUnmatched = $derived.by(() => summary !== null && summary.unmatched + summary.outdated > 0);

    function getCostsText(): string {
        const place = summary?.hasOtherPages ? " on this page" : "";
        return getButtonText(`${summary?.unpriced.length ? "Load" : "Update"} costs for ${count(priced.length)}${place}`, priceBatches.length);
    }

    // How many is only known once the other pages are loaded: one for each page, then one for about 12 badges. The progress counts them.
    const allCostsText = $derived.by(() => {
        const requests = areAllCurrent && allCosts?.canShow ? "" : " (many requests)";
        return `${areAllCurrent ? "Show" : allCosts ? "Update costs for" : "Load costs for"} all unfinished badges${requests}`;
    });

    /** One at a time. What changes during one is in the next, however many times it was asked for. */
    function update(useLatest: boolean = false): Promise<void> {
        isOutdated = true;
        running ??= (async () => {
            try {
                while (isOutdated) {
                    isOutdated = false;
                    summary = await refresh(useLatest);
                    now = Date.now();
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
    async function run(load: (signal: AbortSignal) => Promise<void>, getMessage: (e: unknown) => string, useLatest: boolean = false): Promise<void> {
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
                error = getMessage(e);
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
        }, e => getLoadError(e, "Couldn't load your buy orders. Wait a minute, then try again."), true);
    }

    /** In the background, which goes on when this page is closed. There's nothing here to stop it with. */
    async function loadAllItems(): Promise<void> {
        progress = "Loading your items";
        canStop = false;
        await run(loadItems, e => (e as Error).message);
        canStop = true;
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
        }, e => getLoadError(e, "Couldn't check which bids are for cards. Wait a minute, then try again."));
    }

    /** The lowest listings of the cards, for about 100 cards at once */
    async function loadBatches(batches: CardGame[][], signal: AbortSignal): Promise<void> {
        for (const [i, games] of batches.entries()) {
            signal.throwIfAborted();
            progress = `Loading costs, request ${i + 1} of ${batches.length}`;
            await CardValues.load(games, {delay: BulkDelay, signal});
            await update();
        }
    }

    const CostsError = "Couldn't load all costs. Wait a minute, then try again.";

    function loadCosts(): Promise<void> {
        const batches = priceBatches;
        return run(signal => loadBatches(batches, signal), e => getLoadError(e, CostsError));
    }

    /** Also for the badges on the other pages */
    function loadAllCosts(): Promise<void> {
        let arePagesLoaded = false;
        progress = "Loading the other pages";
        return run(async signal => {
            await loadPages();
            arePagesLoaded = true;
            await update();
            await loadBatches(priceBatches, signal);
        }, e => arePagesLoaded ? getLoadError(e, CostsError) : (e as Error).message);
    }

    function checkBids(): Promise<void> {
        const orders = unchecked;
        return run(async signal => {
            for (const [i, {marketHash, currency, newerThan}] of orders.entries()) {
                signal.throwIfAborted();
                progress = `Checking bids, request ${i + 1} of ${orders.length}`;
                try {
                    const bid = await MarketBids.getSavedOrFetch(CommunityAppid, marketHash, undefined, {currency, newerThan, delay: BulkDelay, signal});
                    if (bid.currency !== currency) {
                        useless = new Set([...useless, marketHash]);
                    }
                } catch (e) {
                    if (!(e instanceof ItemNotFoundError)) {
                        throw e;
                    }
                    useless = new Set([...useless, marketHash]);
                }
                await update();
            }
        }, e => getLoadError(e, "Couldn't check all bids. Wait a minute, then try again."));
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
        update().then(onloaded);
        const clock = setInterval(() => now = Date.now(), Minute / 2);
        onchange(() => update().then(onloaded));
        document.addEventListener("visibilitychange", onvisible); // other tabs save orders and bids too
        return () => {
            clearTimeout(timer);
            clearInterval(clock);
            document.removeEventListener("visibilitychange", onvisible);
        };
    });
</script>


{#if summary?.hasBadges}
    <div class="bar as-badge-bids">
        {#if progress}
            <span role="status">{progress}</span>
            {#if canStop}
                <button type="button" class="btn_grey_black btn_small_thin" onclick={stop}><span>Stop</span></button>
            {/if}
        {:else}
            {#if !summary.isCurrent}
                <span>
                    {#if summary.ordersAt && !isOld(summary.ordersAt, Date.now())}
                        Your buy orders changed while they loaded. Load them again.
                    {:else if summary.ordersAt}
                        Your buy orders are from {formatAge(summary.ordersAt, Date.now())}.
                    {:else}
                        Your buy orders show how your bids stand.
                    {/if}
                </span>
            {:else if summary.bids > 0}
                <span>{getBidsText(summary)}</span>
            {/if}
            {#if timesText}
                <span class="times">{timesText}</span>
            {/if}
            {#if incomparable > 0}
                <span>Couldn't compare {incomparable} {incomparable === 1 ? "bid" : "bids"}. Steam gave another currency or doesn't know the card.</span>
            {/if}
            {#if hasUnmatched}
                <span>{getItemsText(summary)}</span>
            {/if}
            {#if !summary.isCurrent}
                <button type="button" class="btn_grey_black btn_small_thin" onclick={loadOrders}><span>{getButtonText("Load buy orders", summary.orderRequests ?? 1)}</span></button>
            {/if}
            {#if unchecked.length > 0}
                <button type="button" class="btn_grey_black btn_small_thin" onclick={checkBids}><span>{getButtonText("Check bids", unchecked.length)}</span></button>
            {/if}
            {#if nameBatches.length > 0}
                <button type="button" class="btn_grey_black btn_small_thin" onclick={loadNames}><span>{getButtonText("Find bids for cards", nameBatches.length)}</span></button>
            {/if}
            {#if priceBatches.length > 0}
                <button type="button" class="btn_grey_black btn_small_thin" onclick={loadCosts}><span>{getCostsText()}</span></button>
            {/if}
            {#if summary.hasOtherPages}
                <button type="button" class="btn_grey_black btn_small_thin" onclick={loadAllCosts}><span>{allCostsText}</span></button>
            {/if}
            {#if hasUnmatched && canLoadItems}
                <button type="button" class="btn_grey_black btn_small_thin" onclick={loadAllItems}><span>{getLoadItemsText(summary.itemRequests)}</span></button>
            {/if}
        {/if}
        {#if error}
            <span role="alert">{error}</span>
        {/if}
    </div>
{/if}


<style>
    .bar {
        display: contents; /* .as-badge-bar has the layout */
    }

    .times {
        color: #8f98a0;
    }

    [role="alert"] {
        color: #ff9c8f;
    }
</style>
