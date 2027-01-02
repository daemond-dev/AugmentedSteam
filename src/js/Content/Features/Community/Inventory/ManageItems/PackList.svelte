<script lang="ts">
    import type {InventoryItem} from "@Background/Modules/Inventory/_types";
    import LoadBar, {type Update} from "@Content/Features/Community/BoosterCreator/LoadBar.svelte";
    import PackOptions from "@Content/Features/Community/Inventory/ManageItems/PackOptions.svelte";
    import type {Selection} from "@Content/Features/Community/Inventory/ManageItems/bulk";
    import type {OwnedPack} from "@Content/Features/Community/Inventory/ManageItems/packValues";
    import {type BadgeLevelMap, MaxLevel} from "@Content/Modules/Community/BadgeLevels";
    import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
    import {FreshAge, isOld, isStale} from "@Content/Modules/Market/age";
    import CardValues from "@Content/Modules/Market/CardValues";
    import type {LoadTask} from "@Content/Modules/LoadJobs/types";
    import {PacksPerSearch} from "@Content/Modules/Market/ItemPrices";
    import {hasKnownFees} from "@Content/Modules/Market/profit";
    import type {SavedMarket} from "@Content/Modules/Market/savedMarket";
    import {onMount} from "svelte";

    const CommunityAppid = 753;
    const PageSize = 50;
    const RequestDelay = 2000;
    const SalesDelay = 3500; // the same as in the list of packs to craft, Steam allows fewer of these
    const UsualSetSize = 8;

    interface Props {
        packs: OwnedPack[],
        market: SavedMarket,
        setSizes: ReadonlyMap<number, number>,
        levels: BadgeLevelMap,
        profileUrl: string,
        selection: Selection,
        onselect: (changes: Array<[string, number]>) => void,
        onload: () => Promise<void>, // reads what's saved again
        onstart?: (signal: AbortSignal) => Promise<boolean>, // before the first request, finds the currency. False when it can't go on.
        onfailed?: (e: unknown) => Promise<void>,
        getError?: (e: unknown) => string|null, // a message for what only the page around this knows, null for the usual one
        onshow?: (item: InventoryItem) => void, // opens a window about it, the name leads to the market without this
    }

    let { packs, market, setSizes, levels, profileUrl, selection, onselect, onload, onstart, onfailed, getError, onshow }: Props = $props();

    let now: number = $state(Date.now());
    let limit: number = $state(PageSize);
    let unreadable: ReadonlySet<string> = $state.raw(new Set()); // market hashes whose sales failed to load, tried again after a reload

    // Without a currency nothing was loaded yet, onstart finds it with one more request
    const currency = $derived((void market, CurrencyManager.storeCurrency));
    const canCompare = $derived(!currency || hasKnownFees(currency));

    // Anything that was saved. Sales that an older version saved have no times.
    type Loaded = {loadedAt?: number, staleAt?: number}|undefined;
    const needsNewer = (saved: Loaded) => saved?.staleAt !== undefined && isStale({staleAt: saved.staleAt}, now);
    /** How far past its time it is, an item that sells often gets there first */
    const getOverdue = ({loadedAt = 0, staleAt = 0}: NonNullable<Loaded>) => (now - loadedAt) / Math.max(1, staleAt - loadedAt);

    /** The most overdue come first */
    function getStale<T>(list: T[], getSaved: (entry: T) => Loaded): T[] {
        return list
            .flatMap(entry => {
                const saved = getSaved(entry);
                return saved && needsNewer(saved) ? [{entry, overdue: getOverdue(saved)}] : [];
            })
            .sort((a, b) => b.overdue - a.overdue)
            .map(({entry}) => entry);
    }

    const unpriced = $derived(packs.filter(({item, listing}) => {
        const price = market.packs.get(item.appid); // can be of a pack with another name
        return listing === undefined && (!price || needsNewer(price)) && !market.missing.has(item.hash);
    }));
    const toBatches = (list: OwnedPack[]) => CardValues.getBatches(list.map(({item: {appid}}) => ({appid, setSize: setSizes.get(appid) ?? UsualSetSize})));
    const cardBatches = $derived(toBatches(packs.filter(({open}) => open === undefined)));
    const withoutBid = $derived(packs.filter(({item, bid}) => bid === undefined && !market.missing.has(item.hash)));
    const allWithoutSales = $derived([...new Set(packs.flatMap(({item, listing, soldLong, checkable, open}) => [
        ...soldLong === null && listing ? [item.hash] : [],
        ...open && !needsNewer(market.cards.get(item.appid)) ? checkable : [] // old prices are loaded again before any sales
    ]))]);
    const hashesWithoutSales = $derived(allWithoutSales.filter(hash => !unreadable.has(hash)));
    const oldBids = $derived(getStale(
        packs.filter(({bid, item}) => bid !== undefined && !market.missing.has(item.hash)),
        ({item}) => market.bids[item.hash]
    ));
    // One search has the prices of many packs. Steam can know the pack of a renamed game by another name, then it says nothing about this one.
    const oldPrices = $derived(getStale(
        packs.filter(({item: {appid, hash}, bid}) => bid !== undefined && !market.missing.has(hash) && !needsNewer(market.bids[hash])
            && (market.packs.get(appid)?.hash ?? hash) === hash),
        ({loadedAt: {listing}, listingStaleAt}) => listing === null || listingStaleAt === null ? undefined : {loadedAt: listing, staleAt: listingStaleAt}
    ));
    const oldCards = $derived(toBatches(getStale(packs, ({item}) => market.cards.get(item.appid))));
    const oldSales = $derived(getStale(
        [...new Set(packs.flatMap(({item, listing, usual, cardSales}) =>
            [...listing || (listing === null && usual !== null) ? [item.hash] : [], ...cardSales]))].filter(hash => !unreadable.has(hash)),
        hash => market.recent[hash]
    ));

    const step = $derived(!canCompare || packs.length === 0 ? null
        : unpriced.length + cardBatches.length > 0 ? "prices"
        : withoutBid.length > 0 ? "bids"
        : hashesWithoutSales.length > 0 ? "sales"
        : oldBids.length > 0 ? "newer bids"
        : oldPrices.length > 0 ? "newer prices"
        : oldCards.length > 0 ? "newer cards"
        : oldSales.length > 0 ? "newer sales" : null);
    const requests = $derived(getRequests() + (currency ? 0 : 1));

    function getRequests(): number {
        switch (step) {
            case "prices": return Math.ceil(unpriced.length / PacksPerSearch) + cardBatches.length;
            case "bids": return withoutBid.length;
            case "sales": return hashesWithoutSales.length;
            case "newer bids": return oldBids.length;
            case "newer prices": return Math.ceil(oldPrices.length / PacksPerSearch);
            case "newer cards": return oldCards.length;
            case "newer sales": return oldSales.length;
            default: return 0;
        }
    }

    function toPackTasks(list: OwnedPack[]): LoadTask[] {
        const packs = list.map(({item: {appid, hash}}) => ({appid, hash}));
        return Array.from({length: Math.ceil(packs.length / PacksPerSearch)}, (_, i) => (
            {type: "packs", packs: packs.slice(i * PacksPerSearch, (i + 1) * PacksPerSearch)}
        ));
    }

    const toCardTasks = (batches: ReturnType<typeof toBatches>): LoadTask[] => batches.map(games => ({type: "cards", games}));
    const toSalesTasks = (hashes: string[], newerThan?: number): LoadTask[] => hashes.map(hash => ({type: "sales", hash, newerThan}));

    /** Packs Steam doesn't know are saved as missing, so they aren't asked for again today */
    function toBidTasks(list: OwnedPack[]): LoadTask[] {
        return list.map(({item: {hash}, outdatedBidAt}) => (
            {type: "bid", appid: CommunityAppid, hash, newerThan: outdatedBidAt ?? undefined, rememberMissing: true}
        ));
    }

    function getTasks(step: string): LoadTask[] {
        switch (step) {
            case "prices": return [...toPackTasks(unpriced), ...toCardTasks(cardBatches)];
            case "bids": return toBidTasks(withoutBid);
            case "sales": return toSalesTasks(hashesWithoutSales);
            case "newer bids": return toBidTasks(oldBids);
            case "newer prices": return toPackTasks(oldPrices);
            case "newer cards": return toCardTasks(oldCards);
            case "newer sales": return toSalesTasks(oldSales);
            default: return [];
        }
    }

    /** Everything with an age, whether it's stale or not */
    const newer = $derived.by((): Update|null => {
        if (!canCompare || !currency) {
            return null;
        }
        const times: number[] = [];
        const isAged = (time: number|null|undefined) => {
            if (!isOld(time, now)) {
                return false;
            }
            times.push(time!);
            return true;
        };
        const known = packs.filter(({item}) => !market.missing.has(item.hash));
        const forBids = known.filter(({bid, item}) => bid !== undefined && isAged(market.bids[item.hash]?.loadedAt));
        const forPrices = known.filter(pack => !forBids.includes(pack) && isAged(pack.loadedAt.listing)
            && (market.packs.get(pack.item.appid)?.hash ?? pack.item.hash) === pack.item.hash);
        const forCards = packs.filter(({item}) => isAged(market.cards.get(item.appid)?.loadedAt));
        const sales = [...new Set(packs.flatMap(({item, soldLong, cardSales}) => [...soldLong !== null ? [item.hash] : [], ...cardSales]))]
            .filter(hash => !unreadable.has(hash) && isAged(market.recent[hash]?.loadedAt));
        const failed = allWithoutSales.filter(hash => unreadable.has(hash));
        const tasks = [...toCardTasks(toBatches(forCards)), ...toBidTasks(forBids), ...toPackTasks(forPrices), ...toSalesTasks([...sales, ...failed], now - FreshAge)];
        return tasks.length === 0 ? null : {
            target: times.length > 0 ? "all packs" : "",
            what: times.length > 0 ? "newer prices and sales" : "sales",
            oldest: times.length > 0 ? Math.min(...times) : null,
            failed: failed.length > 0 ? `the sales of ${failed.length} ${failed.length === 1 ? "item" : "items"}` : "",
            tasks
        };
    });

    async function prepare(signal: AbortSignal): Promise<boolean> {
        try {
            return (!onstart || await onstart(signal)) && hasKnownFees(CurrencyManager.storeCurrency);
        } catch (e) {
            await onfailed?.(e);
            throw e;
        }
    }

    async function onchange(skipped: string[]): Promise<void> {
        unreadable = new Set([...unreadable, ...skipped]);
        await onload();
    }

    async function onloaded(): Promise<void> {
        now = Date.now();
        await onload().catch(e => console.error(e));
    }

    onMount(() => {
        const timer = setInterval(() => now = Date.now(), 60 * 1000);
        return () => clearInterval(timer);
    });

    function getHold({copies, sellable}: OwnedPack): string {
        if (sellable === copies) {
            return "";
        }
        const locked = copies - sellable;
        return `${copies === 1 ? "" : sellable > 0 ? `${locked} ` : "All "}locked`.replace(/^l/, "L");
    }

    function getBadgeText({item: {appid}, ownedCards}: OwnedPack): string {
        const level = levels[appid]?.level;
        const size = setSizes.get(appid);
        const badge = level === undefined ? "Badge level unknown"
            : level === 0 ? "Badge not crafted"
            : `Badge level ${level}${level >= MaxLevel ? " (highest)" : ""}`;
        const cards = ownedCards === 0 ? "no cards owned"
            : size ? `${ownedCards} of ${size} cards owned`
            : `${ownedCards} ${ownedCards === 1 ? "card" : "cards"} owned`;
        return `${badge} · ${cards}`;
    }

    const unselected = $derived(packs.filter(({item}) => !selection.has(item.hash)));

    function setCopies(input: HTMLInputElement, hash: string, copies: number): void {
        const count = Math.min(copies, Math.max(1, Math.floor(input.valueAsNumber) || 1));
        input.value = String(count);
        onselect([[hash, count]]);
    }
</script>


{#if packs.length === 0}
    <p>You don't have any booster packs.</p>
{:else if !canCompare}
    <p>Can't compare packs in {currency}, because Steam's fees aren't known.</p>
{:else}
    <p class="intro">After fees. Opening counts 3 average cards at their lowest listings.</p>
    <LoadBar {step} {requests} delay={step === "sales" || step === "newer sales" ? SalesDelay : RequestDelay} source="ownPacks" update={newer} {getTasks} {prepare} {onchange} {onloaded} {getError} />
    {#if packs.length > 1 && unselected.length > 0}
        <button type="button" class="btn_grey_grey btn_medium" onclick={() => onselect(unselected.map(({item, copies}) => [item.hash, copies]))}>
            <span>Select all</span>
        </button>
    {/if}

    {#each packs.slice(0, limit).map(pack => ({pack, item: pack.item, copies: pack.copies, hold: getHold(pack)})) as {pack, item, copies, hold} (item.hash)}
        <section aria-label={item.name}>
            <div class="about">
                <label class="tick">
                    <input type="checkbox" checked={selection.has(item.hash)} aria-label="Select {item.name}"
                           onchange={e => onselect([[item.hash, e.currentTarget.checked ? copies : 0]])}>
                </label>
                {#if onshow}
                    <button type="button" class="name" onclick={() => onshow(item)}>{item.name}</button>
                {:else}
                    <a class="name" href="https://steamcommunity.com/market/listings/753/{encodeURIComponent(item.hash)}" target="_blank">{item.name}</a>
                {/if}
                <span class="copies">
                    {#if copies > 1 && selection.has(item.hash)}
                        <input type="number" inputmode="numeric" min="1" max={copies} value={Math.min(selection.get(item.hash)!, copies)}
                               aria-label="Selected copies of {item.name}" onchange={e => setCopies(e.currentTarget, item.hash, copies)}>
                        of
                    {/if}
                    {copies.toLocaleString("en-US")} {copies === 1 ? "copy" : "copies"}
                </span>
            </div>
            <a class="badge" href="{profileUrl.replace(/\/$/, "")}/gamecards/{item.appid}/" target={onshow ? undefined : "_blank"}>{getBadgeText(pack)}</a>
            {#if hold}<p class="hold">{hold}</p>{/if}
            <PackOptions {pack} {now} />
        </section>
    {/each}

    {#if packs.length > limit}
        <button type="button" class="btn_grey_grey btn_medium more" onclick={() => limit += PageSize}>
            <span>Show {Math.min(PageSize, packs.length - limit)} more</span>
        </button>
    {/if}
{/if}


<style>
    .intro {
        margin: 0 0 12px;
    }

    section {
        margin-top: 12px;
        padding-top: 12px;
        border-top: 1px solid var(--line, #32363f);
    }

    .about {
        display: flex;
        flex-wrap: wrap;
        align-items: baseline;
        gap: 4px 12px;
        margin-bottom: 8px;
    }

    .about span, .hold {
        color: var(--quiet, #acb2b8);
    }

    .tick {
        display: flex;
        align-self: stretch;
        align-items: center;
        cursor: pointer;
    }

    .copies input {
        width: 56px;
        padding: 6px 8px;
        border: 1px solid var(--line, #000000);
        border-radius: 3px;
        background: var(--surface, #1b1d22);
        color: var(--text, #dfe3e6);
        font: inherit;
    }

    @media (max-width: 700px) {
        .tick {
            min-width: 32px;
            min-height: 44px;
        }

        .copies input {
            min-height: 44px;
        }
    }

    .name {
        min-width: 0;
        color: var(--accent, #66c0f4);
        font-size: 15px;
        overflow-wrap: anywhere;
    }

    button.name {
        padding: 8px 0;
        border: 0;
        background: none;
        text-align: left;
    }

    .badge {
        display: block;
        margin-bottom: 8px;
        color: var(--text, #ffffff);
        text-decoration: underline;
    }

    .hold {
        margin: 0 0 8px;
    }

    .more {
        display: block;
        margin: 16px auto 0;
    }
</style>
