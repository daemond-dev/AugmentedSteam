<script lang="ts">
    import {onMount} from "svelte";
    import type {BadgeLoads} from "@Content/Features/Community/Badges/badgeLoads.svelte";
    import type {BidsSummary, TimeRange} from "@Content/Features/Community/Badges/FBadgeBids";
    import {holdPage} from "@Content/Modules/Context/pageHold";
    import HoverDropdown from "@Content/Modules/Widgets/HoverDropdown.svelte";
    import {getLoadItemsText} from "@Content/Modules/Community/itemsLoad";
    import JobFollower from "@Content/Modules/LoadJobs/JobFollower.svelte";
    import {getEndText} from "@Content/Modules/LoadJobs/texts";
    import type {LoadTask} from "@Content/Modules/LoadJobs/types";
    import {getBookKey, type BookItem} from "@Content/Modules/Market/bookItem";
    import BuyOrders from "@Content/Modules/Market/BuyOrders";
    import CardValues, {type CardGame} from "@Content/Modules/Market/CardValues";
    import {BulkDelay, RateLimitError} from "@Content/Modules/Market/SteamQueue";
    import {formatAge, formatAgeRange, isOld, isStale} from "@Content/Modules/Market/age";
    import {getLoadError} from "@Content/Modules/Market/loadError";

    interface Props {
        steamId: string,
        loads: BadgeLoads, // what other features have for the button
        ready: Promise<unknown>, // the list has all its badges, and the closed ones are marked
        refresh: (useLatest: boolean) => Promise<BidsSummary>,
        loadPages: () => Promise<void>, // the ones with unfinished badges, throws with a message for the user
        loadItems: () => Promise<void>, // throws with a message for the user
        onchange: (handler: () => void) => void, // more badges on the page, or other ones that are closed
        onloaded: () => void // after a click, or once the rows that were added have their costs and outlines
    }

    let {steamId, loads, ready, refresh, loadPages, loadItems, onchange, onloaded}: Props = $props();

    const CommunityAppid = 753;
    const MaxTimeout = 60 * 60 * 1000;
    const Minute = 60 * 1000;

    let summary: BidsSummary|null = $state.raw(null);
    let now: number = $state(Date.now()); // for the ages
    let progress: string|null = $state(null);
    let error: string|null = $state(null);
    let canStop: boolean = $state(true);
    let abort: AbortController|null = null;
    let timer: ReturnType<typeof setTimeout>|undefined;
    let running: Promise<void>|null = null;
    let isOutdated = false;
    let isStopped = false; // the rest of an update doesn't start then

    const follower = new JobFollower({
        sources: ["badgeUpdate", "badgeBids", "badgeNames", "badgeCosts", "closedMarkets"],
        onchange: () => update(),
        onend: () => onloaded(),
        getFailure: (e, job) => job ? getEndText(job) : getLoadError(e, "Couldn't start loading. Wait a minute, then try again.")
    });
    const isUseless = ({appid, marketHash}: BookItem) => follower.useless.has(getBookKey({appid, marketHash}));
    const shownError = $derived(error ?? follower.error ?? follower.limit);

    const unchecked = $derived.by(() => summary?.unchecked.filter(item => !isUseless(item)) ?? []);
    const allBids = $derived.by(() => summary?.allBids.filter(item => !isUseless(item)) ?? []);
    const incomparable = $derived.by(() => summary?.unchecked.filter(isUseless).length ?? 0);
    const nameBatches = $derived.by(() => CardValues.getBatches(summary?.unnamed ?? []));
    const unpriced = $derived.by(() => summary?.unpriced ?? []);
    const outdatedPrices = $derived.by(() => summary?.outdatedPrices ?? []);
    const duePrices = $derived([...unpriced, ...outdatedPrices]);
    // Items loaded after a badge can have cards it doesn't count yet. Loading them again changes nothing.
    const canLoadItems = $derived.by(() => summary !== null && (summary.outdated > 0 || summary.unmatched > summary.unmatchedByAge));

    const hasUnmatched = $derived.by(() => summary !== null && summary.unmatched + summary.outdated > 0);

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

    /** Opening a card's page updates its price and bid, so a few can be much newer than the rest */
    const getAge = ({oldest, newest}: TimeRange): string => formatAgeRange(oldest, newest, now);

    // Not when this page has badges that came after it
    const allCosts = $derived.by(() => summary?.unpriced.length ? null : summary?.allCosts ?? null);
    const areAllCurrent = $derived.by(() => allCosts !== null && !isStale(allCosts, now));

    const toRange = (time: number): TimeRange => ({oldest: time, newest: time});

    /** What's shown, each with its own time under More */
    const ages = $derived.by(() => {
        const list: Array<{kind: Kind, range: TimeRange, text: string}> = [];
        const add = (kind: Kind, range: TimeRange|null|undefined, text: string, end: string = "") => {
            if (range) {
                list.push({kind, range, text: `${text} ${getAge(range)}${end}`});
            }
        };
        add("orders", summary?.ordersAt ? toRange(summary.ordersAt) : null, "Buy orders loaded");
        add("bids", summary?.bidsAt, "Bids checked");
        if (allCosts && areAllCurrent) {
            add("costs", allCosts, "Costs for all unfinished badges updated");
        } else {
            add("costs", summary?.costsAt, "Costs updated");
        }
        if (summary?.itemsAt && hasUnmatched && canLoadItems) {
            add("items", toRange(summary.itemsAt), "Inventory loaded", `, ${count(summary.unmatched + summary.outdated)} changed since`);
        }
        return list;
    });

    /** The newest one too, or a click that updates only some of them seems to do nothing */
    const timesText = $derived.by(() => {
        if (ages.length === 0) {
            return "";
        }
        const [newest, oldest] = [Math.max(...ages.map(({range}) => range.newest)), Math.min(...ages.map(({range}) => range.oldest))]
            .map(time => getAge(toRange(time))) as [string, string];
        return newest === oldest ? `Updated ${newest}` : `Updated ${newest}, oldest numbers from ${oldest}`;
    });

    /** What the button for it can't solve, or not for long */
    const itemsText = $derived.by(() => {
        if (!summary || !hasUnmatched) {
            return null;
        }
        const badges = count(summary.unmatched + summary.outdated);
        if (!canLoadItems) {
            return `Reload this page to match ${badges} with your inventory.`;
        }
        return summary.itemsAt === null && summary.areItemsTooMany
            ? `Your inventory was too big to save. Load it to see the bids and costs of ${badges} until you leave this page.`
            : null;
    });

    const uncheckedText = $derived.by(() => {
        const old = unchecked.filter(({newerThan}) => newerThan !== undefined).length;
        return old === 0 || unchecked.length === 0 ? "Check new bids" : old === unchecked.length ? "Check old bids" : "Check new and old bids";
    });

    function getCostsText(verb: string, games: CardGame[]): string {
        const place = summary?.hasOtherPages ? " on this page" : "";
        return getButtonText(`${verb} costs for ${count(games.length)}${place}`, countBatches(games));
    }

    // How many is only known once the other pages are loaded: one for each page, then one for about 12 badges. The progress counts them.
    const allCostsText = $derived.by(() => {
        return `${allCosts ? "Update" : "Load"} costs for all unfinished badges (many requests)`;
    });

    /** One at a time. What changes during one is in the next, however many times it was asked for. */
    function update(useLatest: boolean = false): Promise<void> {
        isOutdated = true;
        running ??= (async () => {
            try {
                await ready;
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
        isStopped = false;
        error = null;
        follower.error = null;
        follower.limit = null;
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
        progress = "Loading your inventory";
        canStop = false;
        await run(loadItems, e => (e as Error).message);
        canStop = true;
    }

    const toCardTasks = (batches: CardGame[][]): LoadTask[] => batches.map(games => ({type: "cards", games}));
    const countBatches = (games: CardGame[]): number => CardValues.getBatches(games).length;

    /** The lowest listings of the cards, for about 100 cards at once */
    function loadCosts(games: CardGame[]): Promise<void> {
        error = null;
        const isAll = games.length === duePrices.length; // without the others, some costs are still missing or old at the end
        return follower.start({source: "badgeCosts", what: "costs", ...isAll && summary?.toRecord ? {allCosts: summary.toRecord} : {}}, () => toCardTasks(CardValues.getBatches(games)));
    }

    /** Also for the badges on the other pages. Those pages are loaded into this one, so only the costs go on elsewhere. */
    async function loadAllCosts(): Promise<void> {
        let arePagesLoaded = false;
        progress = "Loading the other pages";
        await run(async signal => {
            await loadPages();
            signal.throwIfAborted();
            arePagesLoaded = true;
        }, e => (e as Error).message);
        if (arePagesLoaded) {
            await loadCosts(duePrices);
        }
    }

    /** Orders can be for a background with a name like a card. Which ones are cards comes last, that can't hold up the bids. */
    const getBidTasks = (orders: BookItem[]): LoadTask[] => [
        ...orders.map(({marketHash, currency, newerThan}): LoadTask => (
            {type: "bid", appid: CommunityAppid, hash: marketHash, currency, newerThan}
        )),
        ...toCardTasks(nameBatches)
    ];

    function checkBids(orders: BookItem[]): Promise<void> {
        error = null;
        return follower.start({source: "badgeBids", what: "bids", verb: "check"}, () => getBidTasks(orders));
    }

    function checkMarkets(): Promise<void> {
        error = null;
        return follower.start({source: "closedMarkets", what: "markets", verb: "check"}, () => loads.markets?.tasks ?? []);
    }

    /** Everything that's missing or too old. The orders and items say which bids and costs that are. */
    async function loadDue(): Promise<void> {
        error = null; // from the load before, that one doesn't hold this one up
        isStopped = false;
        if (!summary?.isCurrent) {
            await loadOrders();
        }
        if (!error && !isStopped && hasUnmatched && canLoadItems) {
            await loadAllItems();
        }
        if (!error && !isStopped) {
            await follower.start(
                {source: "badgeUpdate", what: "bids and costs", ...summary?.toRecord && duePrices.length > 0 ? {allCosts: summary.toRecord} : {}},
                () => [...getBidTasks(unchecked), ...toCardTasks(CardValues.getBatches(duePrices)), ...loads.markets?.tasks ?? []]
            );
        }
    }

    type Kind = "orders"|"bids"|"costs"|"items"|"markets";

    interface Load {
        kind: Kind,
        text: string,
        requests: number,
        run: () => Promise<void>
    }

    const due: Load[] = $derived.by(() => {
        if (!summary) {
            return [];
        }
        const list: Load[] = [];
        const add = (kind: Kind, text: string, requests: number, run: () => Promise<void>) => {
            if (requests > 0) {
                list.push({kind, text, requests, run});
            }
        };
        if (!summary.isCurrent) {
            const requests = summary.orderRequests ?? 1;
            add("orders", getButtonText("Load buy orders", requests), requests, loadOrders);
        }
        const bids = nameBatches.length + unchecked.length;
        add("bids", getButtonText(uncheckedText, bids), bids, () => checkBids(unchecked));
        add("costs", getCostsText("Load", unpriced), countBatches(unpriced), () => loadCosts(unpriced));
        add("costs", getCostsText("Update", outdatedPrices), countBatches(outdatedPrices), () => loadCosts(outdatedPrices));
        if (hasUnmatched && canLoadItems) {
            add("items", getLoadItemsText(summary.itemRequests), summary.itemRequests ?? 1, loadAllItems);
        }
        if (loads.markets) {
            const {text, requests, isAtLeast} = loads.markets;
            add("markets", getButtonText(text, requests).replace("(", isAtLeast ? "(at least " : "("), requests, checkMarkets);
        }
        // Nothing but costs: together, that can take one request less
        return list.length === 2 && unpriced.length > 0 && outdatedPrices.length > 0
            ? [{kind: "costs", text: getCostsText("Update", duePrices), requests: countBatches(duePrices), run: () => loadCosts(duePrices)}]
            : list;
    });

    /** Only worth it now and then */
    const optional: Load[] = $derived.by(() => {
        const list: Load[] = [];
        if (allBids.length > unchecked.length) {
            list.push({kind: "bids", text: getButtonText("Check all bids", allBids.length), requests: allBids.length, run: () => checkBids(allBids)});
        }
        if (summary?.hasOtherPages && !areAllCurrent) {
            list.push({kind: "costs", text: allCostsText, requests: 0, run: loadAllCosts});
        }
        return list;
    });

    const dueText = $derived.by(() => {
        // Missing and old costs are loaded together here, which can take one request less
        const requests = due.reduce((sum, load) => sum + load.requests, 0)
            - countBatches(unpriced) - countBatches(outdatedPrices) + countBatches(duePrices);
        const isRough = !summary?.isCurrent || (hasUnmatched && canLoadItems) || loads.markets?.isAtLeast; // what those need after it isn't known yet
        return getButtonText("Update bids and costs", requests).replace("(", isRough ? "(about " : "(");
    });
    const menu = $derived.by(() => {
        const loads = due.length > 1 ? [...due, ...optional] : optional; // a single one has its own button
        return (["orders", "bids", "costs", "items", "markets"] as const)
            .map(kind => ({kind, age: ages.find(age => age.kind === kind)?.text, loads: loads.filter(load => load.kind === kind)}))
            .filter(({age, loads}) => age || loads.length > 0);
    });

    function stop(): void {
        if (abort) {
            abort.abort();
            isStopped = true;
            progress = "Stopping";
        } else {
            follower.stop();
        }
    }

    onMount(() => {
        const onvisible = () => {
            if (document.visibilityState === "visible") {
                update();
            }
        };
        holdPage(update().then(onloaded));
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
        {#if progress || follower.isLoading}
            <span role="status" {@attach follower.control}>{progress ?? follower.progress}</span>
            {#if canStop}
                <button type="button" class="btn_grey_black btn_small_thin" onclick={stop}><span>Stop</span></button>
            {/if}
        {:else}
            {#if !summary.isCurrent && summary.ordersAt && !isOld(summary.ordersAt, now)}
                <span>Your buy orders changed while they loaded. Load them again.</span>
            {/if}
            {#if summary.bids > 0}
                <span>{getBidsText(summary)}</span>
            {/if}
            {#if timesText}
                <span class="times">{timesText}</span>
            {/if}
            {#if incomparable > 0}
                <span>Couldn't compare {incomparable} {incomparable === 1 ? "bid" : "bids"}. Steam gave another currency or doesn't know the card.</span>
            {/if}
            {#if itemsText}
                <span>{itemsText}</span>
            {/if}
            {#if due.length > 0}
                <button type="button" class="btn_grey_black btn_small_thin" onclick={due.length > 1 ? loadDue : due[0]!.run}><span>{due.length > 1 ? dueText : due[0]!.text}</span></button>
            {/if}
            {#if menu.length > 0}
                <HoverDropdown activeText="More">
                    {#each menu as {kind, age, loads} (kind)}
                        {#if age}
                            <li class="as-note">{age}</li>
                        {/if}
                        {#each loads as {text, run} (text)}
                            <li><button type="button" onclick={run}>{text}</button></li>
                        {/each}
                    {/each}
                </HoverDropdown>
            {/if}
        {/if}
        {#if shownError}
            <span role="alert">{shownError}</span>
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
