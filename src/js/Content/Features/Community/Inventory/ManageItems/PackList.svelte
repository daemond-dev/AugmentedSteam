<script lang="ts">
    import type {InventoryItem} from "@Background/Modules/Inventory/_types";
    import LoadBar from "@Content/Features/Community/BoosterCreator/LoadBar.svelte";
    import PackOptions from "@Content/Features/Community/Inventory/ManageItems/PackOptions.svelte";
    import SendPacks from "@Content/Features/Community/Inventory/ManageItems/SendPacks.svelte";
    import type {OwnedPack} from "@Content/Features/Community/Inventory/ManageItems/packValues";
    import {type BadgeLevelMap, MaxLevel} from "@Content/Modules/Community/BadgeLevels";
    import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
    import {isStale} from "@Content/Modules/Market/age";
    import CardValues from "@Content/Modules/Market/CardValues";
    import ItemPrices, {PacksPerSearch} from "@Content/Modules/Market/ItemPrices";
    import MarketBids, {ItemNotFoundError} from "@Content/Modules/Market/MarketBids";
    import {hasKnownFees} from "@Content/Modules/Market/profit";
    import type {SavedMarket} from "@Content/Modules/Market/savedMarket";
    import SoldCounts from "@Content/Modules/Market/SoldCounts";
    import {RateLimitError} from "@Content/Modules/Market/SteamQueue";
    import {onMount} from "svelte";

    const CommunityAppid = 753;
    const PageSize = 50;
    const RequestDelay = 2000;
    const SalesDelay = 3500; // the same as in the list of packs to craft, Steam allows fewer of these
    const UsualSetSize = 8;
    const MaxFailures = 3; // in a row, then something else is wrong

    interface Props {
        packs: OwnedPack[],
        market: SavedMarket,
        setSizes: ReadonlyMap<number, number>,
        levels: BadgeLevelMap,
        profileUrl: string,
        steamId: string, // of the account that's signed in
        onload: () => Promise<void>, // reads what's saved again
        onstart?: (signal: AbortSignal) => Promise<boolean>, // before the first request, finds the currency. False when it can't go on.
        onfailed?: (e: unknown) => Promise<void>,
        getError?: (e: unknown) => string|null, // a message for what only the page around this knows, null for the usual one
        onshow?: (item: InventoryItem) => void, // opens a window about it, the name leads to the market without this
    }

    let { packs, market, setSizes, levels, profileUrl, steamId, onload, onstart, onfailed, getError, onshow }: Props = $props();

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
    const hashesWithoutSales = $derived([...new Set(packs.flatMap(({item, listing, soldLong, checkable, open}) => [
        ...soldLong === null && listing ? [item.hash] : [],
        ...open && !needsNewer(market.cards.get(item.appid)) ? checkable : [] // old prices are loaded again before any sales
    ]))].filter(hash => !unreadable.has(hash)));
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

    async function loadPrices(list: OwnedPack[], batches: ReturnType<typeof toBatches>, label: string, signal: AbortSignal, report: (text: string) => void): Promise<void> {
        const missing = list.map(({item: {appid, hash}}) => ({appid, hash}));
        const total = getRequests();
        let request = 0;
        for (let i = 0; i < missing.length; i += PacksPerSearch) {
            signal.throwIfAborted();
            report(`Loading ${label}, request ${++request} of ${total}`);
            await ItemPrices.loadPacks(missing.slice(i, i + PacksPerSearch), {delay: RequestDelay, signal});
            await onload();
        }
        await loadCards(batches, signal, report, label, request, total);
    }

    async function loadCards(
        batches: ReturnType<typeof toBatches>, signal: AbortSignal, report: (text: string) => void, label: string, before = 0, total = batches.length
    ): Promise<void> {
        for (const [i, batch] of batches.entries()) {
            signal.throwIfAborted();
            report(`Loading ${label}, request ${before + i + 1} of ${total}`);
            await CardValues.load(batch, {delay: RequestDelay, signal});
            await onload();
        }
    }

    async function loadBids(list: OwnedPack[], label: string, signal: AbortSignal, report: (text: string) => void): Promise<void> {
        const currency = CurrencyManager.storeCurrency;
        for (const [i, {item: {hash}, outdatedBidAt}] of list.entries()) {
            signal.throwIfAborted();
            report(`Loading ${label}, request ${i + 1} of ${list.length}`);
            try {
                const bid = await MarketBids.getSavedOrFetch(CommunityAppid, hash, undefined, {
                    currency, newerThan: outdatedBidAt ?? undefined, rememberMissing: true, delay: RequestDelay, signal
                });
                if (bid.currency !== currency) {
                    throw new Error(`The bid isn't in ${currency}`);
                }
            } catch (e) {
                if (!(e instanceof ItemNotFoundError)) { // saved as missing, so it isn't asked for again today
                    throw e;
                }
            }
            await onload();
        }
    }

    async function loadSales(hashes: string[], label: string, signal: AbortSignal, report: (text: string) => void): Promise<void> {
        let failures = 0;
        for (const [i, hash] of hashes.entries()) {
            signal.throwIfAborted();
            report(`Loading ${label}, request ${i + 1} of ${hashes.length}`);
            try {
                await SoldCounts.loadRecent(CommunityAppid, hash, {delay: SalesDelay, signal});
                failures = 0;
            } catch (e) {
                if (signal.aborted || e instanceof RateLimitError || ++failures === MaxFailures) {
                    throw e;
                }
                console.error(e);
                unreadable = new Set([...unreadable, hash]);
                if (i === hashes.length - 1) {
                    throw e;
                }
            }
            await onload();
        }
    }

    async function load(signal: AbortSignal, report: (text: string) => void): Promise<void> {
        const current = step;
        try {
            if (onstart && !await onstart(signal) || !hasKnownFees(CurrencyManager.storeCurrency)) {
                return;
            }
            switch (current) {
                case "prices": await loadPrices(unpriced, cardBatches, "prices", signal, report); break;
                case "bids": await loadBids(withoutBid, "bids", signal, report); break;
                case "sales": await loadSales(hashesWithoutSales, "sales", signal, report); break;
                case "newer bids": await loadBids(oldBids, "newer bids", signal, report); break;
                case "newer prices": await loadPrices(oldPrices, [], "newer prices", signal, report); break;
                case "newer cards": await loadCards(oldCards, signal, report, "newer cards"); break;
                case "newer sales": await loadSales(oldSales, "newer sales", signal, report); break;
            }
        } catch (e) {
            await onfailed?.(e);
            throw e;
        }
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
</script>


{#if packs.length > 0}
    <SendPacks {packs} {steamId} />
{/if}
{#if packs.length === 0}
    <p>You don't have any booster packs.</p>
{:else if !canCompare}
    <p>Can't compare packs in {currency}, because Steam's fees aren't known.</p>
{:else}
    <p class="intro">After fees. Opening counts 3 average cards at their lowest listings.</p>
    <LoadBar {step} {requests} delay={step === "sales" || step === "newer sales" ? SalesDelay : RequestDelay} {load} {onloaded} {getError} />

    {#each packs.slice(0, limit).map(pack => ({pack, item: pack.item, copies: pack.copies, hold: getHold(pack)})) as {pack, item, copies, hold} (item.hash)}
        <section aria-label={item.name}>
            <div class="about">
                {#if onshow}
                    <button type="button" class="name" onclick={() => onshow(item)}>{item.name}</button>
                {:else}
                    <a class="name" href="https://steamcommunity.com/market/listings/753/{encodeURIComponent(item.hash)}" target="_blank">{item.name}</a>
                {/if}
                <span>{copies.toLocaleString("en-US")} {copies === 1 ? "copy" : "copies"}</span>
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
