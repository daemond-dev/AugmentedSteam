<script lang="ts">
    import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
    import {CardsPerBooster} from "@Content/Modules/Market/GemCosts";
    import GameMarkets from "@Content/Modules/Market/GameMarkets";
    import ItemPrices from "@Content/Modules/Market/ItemPrices";
    import MarketBids, {ItemNotFoundError, type KeptBid, type KeptSack, type TMarketBid} from "@Content/Modules/Market/MarketBids";
    import {getCurrent, type CurrentItem} from "@Content/Modules/Market/bidPrice";
    import MarketStatus from "@Content/Modules/Market/MarketStatus";
    import {formatPackPrice} from "@Content/Modules/Market/packPrice";
    import {getGemsCost, getSackPrice} from "@Content/Modules/Market/profit";
    import SoldCounts, {type RecentSales} from "@Content/Modules/Market/SoldCounts";
    import {formatAge, getDaysSince, getLongGap, isOld} from "@Content/Modules/Market/age";
    import {getLoadError} from "@Content/Modules/Market/loadError";
    import {getBadgeUrl, getMarketUrl, getPackHash, isPackOpen, PacksChanged, type Pack} from "@Content/Features/Community/BoosterCreator/packList";
    import {onMount} from "svelte";

    const CommunityAppid = 753;
    const SelectDelay = 600; // the arrow keys go through many games

    interface Props {
        packs: Pack[],
        country: string
    }

    let { packs, country }: Props = $props();

    const currency = CurrencyManager.storeCurrency;

    let pack = $state.raw<Pack|null>(null);
    let hash: string = $state("");
    let bid = $state.raw<TMarketBid & Partial<KeptBid>|null>(null); // without the times when it was just loaded
    let listing: CurrentItem["listing"] = $state.raw(null); // can be newer than the bid
    let sold: number|null = $state(null);
    let recent = $state.raw<RecentSales|null>(null); // only what the list loaded, this panel doesn't ask for it
    let sack = $state.raw<KeptSack|null>(null); // what's saved, the list below loads it
    let isMissing: boolean = $state(false);
    let isClosed: boolean = $state(false);
    let error: string|null = $state(null);
    let isLoading: boolean = $state(false);
    let abort: AbortController|null = null;

    const link = $derived(getMarketUrl(pack?.appid ?? 0, hash, isMissing));

    const isBidStale = $derived(bid?.staleAt !== undefined && bid.staleAt <= Date.now()); // the bid is read again every minute

    /** In gems and at the lowest listing for a sack, like the button on badge pages */
    const craft = $derived.by(() => {
        if (!pack) {
            return null;
        }
        const sackPrice = sack && getSackPrice(sack, "listing");
        const [gems, perCard] = [pack.gems, pack.gems / CardsPerBooster].map(gems => Math.round(gems).toLocaleString("en-US"));
        return {
            price: sack && sackPrice !== null ? format(getGemsCost(pack.gems, sackPrice), sack.currency) : null,
            gems: `${gems} gems · ${perCard}/card`
        };
    });

    function format(amount: number, currency: string): string {
        return formatPackPrice(amount / 100, currency);
    }

    function getSavedFor(selected: Pack, defaultHash: string) {
        return Promise.all([
            ItemPrices.getKeptPacks(), MarketBids.getAllKept(CommunityAppid),
            SoldCounts.getAllSaved(CommunityAppid), MarketStatus.getAllSaved(CommunityAppid),
            MarketBids.getAllMissing(CommunityAppid), GameMarkets.getSaved(), SoldCounts.getAllRecent(CommunityAppid)
        ]).then(([prices, bids, sold, isOpen, missing, games, recent]) => {
            const kept = prices.get(selected.appid);
            const hash = kept?.hash ?? defaultHash; // a renamed game's pack keeps its name for longer than a price is saved
            const now = Date.now();
            const {bid, listing, outdatedBidAt} = getCurrent(bids[hash], kept, currency);
            const isUnlisted = listing?.price === null;
            const isListed = listing !== null && !isUnlisted;
            const canBeSold = isPackOpen(selected.appid, hash, {isOpen, games});
            // Steam keeps the old bids of a pack that can't be sold. One that was for sale an hour ago at most still can.
            const isUnsure = isUnlisted && canBeSold === undefined && !(bid && bid.lowestListing > 0 && !isOld(bid.loadedAt, now));
            return {
                hash,
                bid,
                listing,
                outdatedBidAt,
                sold: sold[hash] ?? null,
                recent: recent[hash] ?? null,
                isClosed: canBeSold === false && (!isListed || isOld(listing.loadedAt, now)),
                isMissing: missing.has(hash),
                isUnsure,
                needsStatus: isUnsure && !isOld(listing?.loadedAt, now) // an older one gets a new bid first, that can say it's for sale
            };
        });
    }

    /** One request has the lowest price, the highest bid and how many there are of both */
    async function fetchBid(selected: Pack, outdatedBidAt: number|null, signal: AbortSignal): Promise<TMarketBid> {
        const options = {currency, rememberMissing: true, signal};
        try {
            return await MarketBids.getSavedOrFetch(CommunityAppid, hash, undefined, {...options, newerThan: outdatedBidAt ?? undefined});
        } catch (e) {
            if (!(e instanceof ItemNotFoundError)) {
                throw e;
            }

            // The pack of a renamed game keeps its old name, a search finds it if one is for sale
            await ItemPrices.loadPacks([{appid: selected.appid, hash}], {signal});
            const found = await getSavedFor(selected, hash);
            signal.throwIfAborted();
            if (found.hash === hash) {
                throw e;
            }
            hash = found.hash;
            return await MarketBids.getSavedOrFetch(CommunityAppid, hash, undefined, {...options, newerThan: found.outdatedBidAt ?? undefined});
        }
    }

    /** Steam keeps the old bids of packs that can no longer be sold, so they're only shown once that's known */
    async function loadStatus(signal: AbortSignal): Promise<void> {
        const isOpen = await MarketStatus.getSavedOrFetch(CommunityAppid, hash, {signal});
        signal.throwIfAborted();
        isClosed = !isOpen;
    }

    function showPrices({isClosed, isUnsure, ...saved}: Awaited<ReturnType<typeof getSavedFor>>): void {
        const isShown = !isClosed && !isUnsure;
        bid = isShown ? saved.bid : null;
        listing = isShown ? saved.listing : null;
    }

    /** @param isAsked The user wants newer prices, picking a pack only loads stale ones */
    async function loadAll(selected: Pack, delay: number, isAsked: boolean, signal: AbortSignal): Promise<void> {
        const saved = await getSavedFor(selected, hash);
        if (signal.aborted) {
            return;
        }
        hash = saved.hash;
        isClosed = saved.isClosed;
        sold = saved.sold;
        recent = saved.recent;
        showPrices(saved);
        const needsBid = !bid || isBidStale || (isAsked && isOld(bid.loadedAt, Date.now()));
        if (isClosed || (!needsBid && sold !== null)) {
            return;
        }

        await new Promise(resolve => setTimeout(resolve, delay));
        signal.throwIfAborted();
        if (saved.needsStatus) {
            await loadStatus(signal);
        }
        if (needsBid && !isClosed) {
            const loaded = await fetchBid(selected, saved.outdatedBidAt, signal);
            signal.throwIfAborted();
            if (loaded.lowestListing <= 0 && !saved.needsStatus) {
                await loadStatus(signal);
            }
            bid = isClosed ? null : loaded;
            listing = bid && getCurrent(bid, undefined, null).listing;
        }
        if (sold === null && !isClosed) {
            const loaded = await SoldCounts.getSavedOrFetch(CommunityAppid, hash, country, {signal});
            signal.throwIfAborted();
            sold = loaded;
        }
        window.dispatchEvent(new Event(PacksChanged));
    }

    const requests = $derived.by(() => {
        const needsBid = !bid || isBidStale || isOld(bid.loadedAt, Date.now());
        const count = Math.max(1, Number(needsBid) + Number(sold === null));
        // Another one when it isn't sure that the pack can still be sold
        return needsBid ? `${count} or ${count + 1} requests` : "1 request";
    });

    async function loadSack(): Promise<void> {
        sack = await MarketBids.getKeptSack();
    }

    async function load(selected: Pack|null, delay: number, isAsked: boolean = false): Promise<void> {
        abort?.abort();
        const {signal} = abort = new AbortController();

        pack = selected;
        bid = null;
        listing = null;
        sold = null;
        recent = null;
        isMissing = false;
        isClosed = false;
        error = null;
        hash = selected ? getPackHash(selected) : "";
        isLoading = selected !== null;
        if (!selected) {
            return;
        }

        loadSack().catch(e => console.error(e));
        try {
            await loadAll(selected, delay, isAsked, signal);
        } catch (e) {
            if (signal.aborted) {
                return;
            }
            if (e instanceof ItemNotFoundError) {
                isMissing = true;
            } else {
                console.error(e);
                error = getLoadError(e, "Couldn't load the prices. Wait a minute, then try again.");
            }
        } finally {
            if (!signal.aborted) {
                isLoading = false;
            }
        }
    }

    /** The list could have loaded this pack, and prices expire. Sends nothing. */
    async function refresh(): Promise<void> {
        const selected = pack;
        if (selected) {
            await loadSack();
        }
        if (!selected || isLoading || document.visibilityState !== "visible") {
            return;
        }
        const saved = await getSavedFor(selected, hash);
        if (pack !== selected || isLoading || (isMissing && saved.isMissing && !saved.isClosed && (!saved.bid || isOld(saved.bid.loadedAt, Date.now())))) {
            return;
        }
        isMissing = false;
        isClosed = saved.isClosed;
        hash = saved.hash;
        sold = saved.sold;
        recent = saved.recent;
        showPrices(saved);
        if (isClosed || (bid && !isBidStale && sold !== null)) {
            error = null;
        }
    }

    onMount(() => {
        // Steam's form keeps the game it shows in the address, however it was picked. Going back to the empty entry
        // clears the address without an event, so that one comes from the list itself.
        const update = () => {
            const appid = parseInt(location.hash.slice(1));
            if (appid !== pack?.appid) {
                load(packs.find(pack => pack.appid === appid) ?? null, SelectDelay);
            }
        };
        update();
        const onRefresh = () => {
            refresh().catch(e => console.error(e));
        };
        const list = document.querySelector<HTMLSelectElement>("#booster_game_selector");
        const onPick = () => {
            if (!list?.value) {
                load(null, 0);
            }
        };
        list?.addEventListener("change", onPick);
        window.addEventListener("hashchange", update);
        window.addEventListener(PacksChanged, onRefresh);
        document.addEventListener("visibilitychange", onRefresh);
        const timer = setInterval(onRefresh, 60 * 1000);
        return () => {
            clearInterval(timer);
            list?.removeEventListener("change", onPick);
            window.removeEventListener("hashchange", update);
            window.removeEventListener(PacksChanged, onRefresh);
            document.removeEventListener("visibilitychange", onRefresh);
            abort?.abort();
        };
    });

    const isSameLoad = $derived.by(() => typeof bid?.loadedAt === "number" && listing?.loadedAt === bid.loadedAt);
</script>


{#snippet age(loadedAt: number|null|undefined)}
    {#if typeof loadedAt === "number" && isOld(loadedAt, Date.now())}
        <span>loaded {formatAge(loadedAt, Date.now())}</span>
    {/if}
{/snippet}

{#if pack}
    <section aria-label="Market prices for {pack.name}">
        <div class="links">
            <a href={link} target="_blank">{isMissing ? "Search the market for this game" : "View on the market"}</a>
            <a href={getBadgeUrl(pack.appid)} target="_blank">View badge</a>
        </div>
        <dl>
            {#if craft}
                <dt>Cost to craft</dt>
                <dd>
                    {#if craft.price}
                        {craft.price}
                        <span>{craft.gems}</span>
                        {@render age(sack?.loadedAt)}
                    {:else}
                        {craft.gems}
                    {/if}
                </dd>
            {/if}
            {#if !isMissing && !isClosed}
                <dt>Lowest price</dt>
                <dd>
                    {#if listing}
                        {listing.price !== null ? format(listing.price, bid?.currency ?? currency) : "None for sale"}
                        {#if listing.price !== null && listing.forSale !== null}
                            <span>{listing.forSale.toLocaleString("en-US")} for sale</span>
                        {/if}
                        {#if !isSameLoad}{@render age(listing.loadedAt)}{/if}
                    {:else if isLoading}
                        Loading…
                    {/if}
                </dd>
                <dt>Highest bid</dt>
                <dd>
                    {#if bid}
                        {bid.amount > 0 ? format(bid.amount, bid.currency) : "No bids"}
                        {#if bid.amount > 0 && bid.wanted !== undefined}
                            <span title="How many copies people want to buy, at any price">{bid.wanted.toLocaleString("en-US")} wanted</span>
                        {/if}
                        {#if !isSameLoad}{@render age(bid.loadedAt)}{/if}
                    {:else if isLoading}
                        Loading…
                    {/if}
                </dd>
                <dt>Sold in 24 hours</dt>
                <dd>{sold !== null ? sold.toLocaleString("en-US") : isLoading ? "Loading…" : ""}</dd>
                {#if recent}
                    <dt>Sold in 30 days</dt>
                    <dd>
                        {recent.count.toLocaleString("en-US")}
                        {#if recent.sellingDays !== undefined && recent.count > 0}
                            <span>on {recent.sellingDays} of 30 days</span>
                        {/if}
                        {#if typeof recent.lastSaleAt === "number" && getDaysSince(recent.lastSaleAt, Date.now()) >= 2}
                            <span>last sale {getDaysSince(recent.lastSaleAt, Date.now())} days ago</span>
                        {/if}
                        {#if getLongGap(recent.longestGap, recent.lastSaleAt, Date.now()) !== null}
                            <span>longest gap {recent.longestGap} days</span>
                        {/if}
                        {@render age(recent.loadedAt)}
                    </dd>
                {/if}
            {/if}
        </dl>
        {#if isMissing}
            <p>This pack wasn't found on the market. The game may have been renamed.</p>
        {:else if isClosed}
            <p>This pack can no longer be bought or sold on the market.</p>
        {:else if isSameLoad && isOld(bid?.loadedAt, Date.now())}
            <p>Price and bid loaded {formatAge(bid!.loadedAt!, Date.now())}.</p>
        {/if}
        {#if error}
            <p role="alert">{error}</p>
        {/if}
        {#if error || (!isLoading && !isMissing && !isClosed && (!bid || isBidStale || sold === null))}
            <button type="button" class="btn_grey_grey btn_medium" onclick={() => load(pack, 0, true)}>
                <span>{error ? "Try again" : "Load prices"} ({requests})</span>
            </button>
        {/if}
    </section>
{/if}


<style>
    section {
        margin: 12px 0 24px;
        color: #dfe3e6;
        font-size: 14px;
        text-align: left;
    }

    a {
        color: #66c0f4;
    }

    /* A link that moves to the next line starts under the first one */
    .links {
        display: flex;
        flex-wrap: wrap;
        gap: 4px 16px;
    }

    a:hover {
        text-decoration: underline;
    }

    dl {
        display: grid;
        grid-template-columns: auto 1fr;
        gap: 4px 16px;
        margin: 8px 0 0;
    }

    dt {
        color: #acb2b8;
    }

    /* A number that moves to the next line on a phone starts under the price */
    dd {
        display: flex;
        flex-wrap: wrap;
        column-gap: 8px;
        margin: 0;
        color: #ffffff;
    }

    dd span {
        color: #acb2b8;
        white-space: nowrap;
    }

    p {
        margin: 8px 0;
    }
</style>
