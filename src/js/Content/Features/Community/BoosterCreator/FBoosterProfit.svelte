<script lang="ts">
    import browser from "webextension-polyfill";
    import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
    import Price from "@Content/Modules/Currency/Price";
    import {SackHash} from "@Content/Modules/Market/GemCosts";
    import ItemPrices, {PacksPerSearch, type PackPrice} from "@Content/Modules/Market/ItemPrices";
    import MarketBids, {ItemNotFoundError, type TMarketBid} from "@Content/Modules/Market/MarketBids";
    import {formatPerCard} from "@Content/Modules/Market/packPrice";
    import {formatProfit} from "@Content/Modules/Market/profit";
    import MarketStatus from "@Content/Modules/Market/MarketStatus";
    import SoldCounts, {type RecentSales} from "@Content/Modules/Market/SoldCounts";
    import SteamQueue, {RateLimitError} from "@Content/Modules/Market/SteamQueue";
    import getPackRows, {getMarketUrl, getPackHash, needsSales, PacksChanged, sortRows, type Pack, type PackRow, type SortColumn} from "@Content/Features/Community/BoosterCreator/packList";
    import {onMount} from "svelte";

    const CommunityAppid = 753;
    const PageSize = 100;
    const RequestDelay = 2000; // there can be many, Steam blocks more than about 50 a minute
    const SalesDelay = 3500; // Steam is said to allow fewer of these, about 20 a minute
    const MaxMisses = 5; // in a row, by then something else could be wrong

    const Columns: Array<{key: SortColumn, label: string, title?: string}> = [
        {key: "name", label: "Game"},
        {key: "gems", label: "Gems"},
        {key: "cost", label: "Cost"},
        {key: "forSale", label: "For sale"},
        {key: "wanted", label: "Wanted", title: "How many copies people want to buy, at any price"},
        {key: "sold", label: "Sold in 24 hours"},
        {key: "received", label: "You receive"},
        {key: "profit", label: "Profit now", title: "Sold to the highest bid"},
        {key: "listProfit", label: "Profit if listed", title: "Put up for sale, once somebody buys it"}
    ];

    interface Props {
        packs: Pack[]
    }

    let { packs }: Props = $props();

    const currency = CurrencyManager.storeCurrency;

    let prices: Map<number, PackPrice> = $state.raw(new Map());
    let bids: Record<string, TMarketBid> = $state.raw({});
    let sold: Record<string, number> = $state.raw({});
    let recent: Record<string, RecentSales> = $state.raw({});
    let notFound: ReadonlySet<string> = $state.raw(new Set());
    let isOpen: Record<string, boolean> = $state.raw({});
    let sack: TMarketBid|null = $state.raw(null);

    let search: string = $state("");
    let profitableOnly: boolean = $state(false);
    let sortColumn: SortColumn = $state("profit");
    let isDescending: boolean = $state(true);
    let limit: number = $state(PageSize);
    let progress: string|null = $state(null);
    let error: string|null = $state(null);
    let limitedUntil: number|null = $state(null); // saved, so it's still known after a reload
    let abort: AbortController|null = $state.raw(null);

    const rows = $derived(getPackRows(packs, {prices, bids, sold, recent, notFound, isOpen, sack}));
    // Only for the list, bids are loaded in the order of the rows
    const shown = $derived(sortRows(rows.filter(({name, profit, listProfit}) =>
        name.toLowerCase().includes(search.trim().toLowerCase()) && (!profitableOnly || (profit ?? 0) > 0 || (listProfit ?? 0) > 0)
    ), sortColumn, isDescending));

    const unpriced = $derived(packs.filter(({appid}) => !prices.has(appid)));
    const unchecked = $derived(rows.filter(({status}) => status === "unchecked"));
    const withoutSales = $derived(rows.filter(needsSales));

    const step = $derived(unpriced.length > 0 || !sack ? "prices" : unchecked.length > 0 ? "bids" : withoutSales.length > 0 ? "sales" : null);
    const requests = $derived(step === "prices"
        ? Math.ceil(unpriced.length / PacksPerSearch) + (sack ? 0 : 1)
        : step === "bids" ? unchecked.length : withoutSales.length);

    async function loadSaved(): Promise<void> {
        const [savedPrices, savedBids, savedSold, savedRecent, savedMissing, savedStatus, savedLimit] = await Promise.all([
            ItemPrices.getSavedPacks(),
            MarketBids.getAllSaved(CommunityAppid),
            SoldCounts.getAllSaved(CommunityAppid),
            SoldCounts.getAllRecent(CommunityAppid),
            MarketBids.getAllMissing(CommunityAppid),
            MarketStatus.getAllSaved(CommunityAppid),
            SteamQueue.getLimitedUntil()
        ]);
        prices = savedPrices;
        bids = savedBids;
        sold = savedSold;
        recent = savedRecent;
        notFound = savedMissing;
        isOpen = savedStatus;
        limitedUntil = savedLimit;
        const savedSack = savedBids[SackHash];
        sack = savedSack?.currency === currency ? savedSack : null;
    }

    async function loadPrices(signal: AbortSignal): Promise<void> {
        const missing = unpriced;
        const total = requests;
        let request = 0;

        // First, the prices are no use without it
        if (!sack) {
            progress = `Loading prices, request ${++request} of ${total}`;
            const loaded = await MarketBids.getSavedOrFetch(CommunityAppid, SackHash, undefined, {currency, delay: RequestDelay, signal});
            if (loaded.currency !== currency) {
                throw new Error(`The gem price isn't in ${currency}`);
            }
            await loadSaved();
        }

        for (let i = 0; i < missing.length; i += PacksPerSearch) {
            signal.throwIfAborted();
            progress = `Loading prices, request ${++request} of ${total}`;
            const batch = missing
                .slice(i, i + PacksPerSearch)
                .map(pack => ({appid: pack.appid, hash: getPackHash(pack)}));
            await ItemPrices.loadPacks(batch, RequestDelay, signal);
            await loadSaved();
        }
    }

    /** The ones that could make the most come first */
    async function loadBids(signal: AbortSignal): Promise<void> {
        const missing = unchecked;
        let total = missing.length;
        let request = 0;
        let misses = 0;
        for (const {hash, needsStatus} of missing) {
            signal.throwIfAborted();
            progress = `Loading bids, request ${++request} of ${total}`;
            let bid: TMarketBid;
            try {
                if (needsStatus) {
                    const canBeSold = await MarketStatus.getSavedOrFetch(CommunityAppid, hash, {delay: RequestDelay, signal});
                    isOpen = {...isOpen, [hash]: canBeSold};
                    if (!canBeSold) {
                        misses = 0;
                        continue;
                    }
                    progress = `Loading bids, request ${++request} of ${++total}`;
                }
                bid = await MarketBids.getSavedOrFetch(CommunityAppid, hash, undefined, {
                    currency, rememberMissing: true, delay: RequestDelay, signal
                });
                if (bid.lowestListing <= 0 && !isOpen[hash]) {
                    progress = `Loading bids, request ${++request} of ${++total}`;
                    const canBeSold = await MarketStatus.getSavedOrFetch(CommunityAppid, hash, {delay: RequestDelay, signal});
                    isOpen = {...isOpen, [hash]: canBeSold};
                }
            } catch (e) {
                // A renamed game's pack has a different name, that's only known when one is for sale
                if (!(e instanceof ItemNotFoundError)) {
                    throw e;
                }
                notFound = new Set([...notFound, hash]);
                if (++misses === MaxMisses) {
                    await MarketBids.fetch(CommunityAppid, SackHash, {delay: RequestDelay, signal}); // fails too when it isn't about the names
                    misses = 0;
                }
                continue;
            }
            misses = 0;
            if (bid.currency !== currency) {
                throw new Error(`The bid isn't in ${currency}`);
            }
            bids = {...bids, [hash]: bid};
        }
    }

    /** Only for packs that could make a profit, it's another request for each */
    async function loadSales(signal: AbortSignal): Promise<void> {
        const missing = withoutSales;
        for (const [i, {hash}] of missing.entries()) {
            signal.throwIfAborted();
            progress = `Loading sales, request ${i + 1} of ${missing.length}`;
            await SoldCounts.loadRecent(CommunityAppid, hash, {delay: SalesDelay, signal});
            [sold, recent] = await Promise.all([SoldCounts.getAllSaved(CommunityAppid), SoldCounts.getAllRecent(CommunityAppid)]);
        }
    }

    async function load(): Promise<void> {
        const controller = new AbortController();
        const loading = step;
        abort = controller;
        error = null;
        try {
            await (loading === "prices" ? loadPrices : loading === "bids" ? loadBids : loadSales)(controller.signal);
        } catch (e) {
            if (!browser.runtime?.id) { // this page can't reach the extension anymore
                error = "The extension was reloaded or updated. Reload this page to go on.";
            } else if (!controller.signal.aborted && !(e instanceof RateLimitError)) { // that has its own message
                console.error(e);
                error = `Couldn't load all ${loading}. Wait a minute, then try again.`;
            }
        }
        await loadSaved().catch(e => console.error(e));
        progress = null;
        abort = null;
        window.dispatchEvent(new Event(PacksChanged));
    }

    function onclick(): void {
        if (abort) {
            abort.abort();
            progress = "Stopping";
        } else if (step) {
            load();
        }
    }

    function formatDuration(requests: number): string {
        const minutes = Math.round(requests * (step === "sales" ? SalesDelay : RequestDelay) / 60_000);
        return minutes < 2 ? "" : `, about ${minutes} minutes`;
    }

    /** Numbers start with the highest, names with A */
    function sortBy(column: SortColumn): void {
        isDescending = column === sortColumn ? !isDescending : column !== "name";
        sortColumn = column;
    }

    /** Steam's form listens to its own list */
    function pick({appid}: PackRow): void {
        const select = document.querySelector<HTMLSelectElement>("#booster_game_selector");
        if (!select) {
            return;
        }
        select.value = String(appid);
        select.dispatchEvent(new Event("change", {bubbles: true}));
        select.scrollIntoView({block: "center"});
        select.focus({preventScroll: true});
    }

    onMount(() => {
        const refresh = () => {
            if (!abort && document.visibilityState === "visible") {
                loadSaved().catch(e => console.error(e));
            }
        };
        refresh();
        document.addEventListener("visibilitychange", refresh);
        window.addEventListener(PacksChanged, refresh);
        const timer = setInterval(refresh, 60 * 1000); // prices expire
        return () => {
            clearInterval(timer);
            document.removeEventListener("visibilitychange", refresh);
            window.removeEventListener(PacksChanged, refresh);
        };
    });
</script>


{#snippet packPrice(amount: number|null)}
    {#if amount !== null}
        {new Price(amount / 100, currency).toString()}
        <div class="note">{formatPerCard(amount / 100, currency)}</div>
    {/if}
{/snippet}

<section aria-labelledby="as-pack-profit">
    <h3 id="as-pack-profit">Profit by booster pack</h3>
    <p>
        Both profits are after fees and the price of the gems. "Profit now" is from selling to the highest bid.
        "Profit if listed" is from putting the pack up for sale, once somebody buys it.
        It uses the lowest listing, or the median price of the last 30 days if that's lower.
        Prices are saved for an hour.
    </p>

    <div class="bar">
        <!-- One button for all steps, the keyboard focus would be lost if it was replaced -->
        <button type="button" class="btn_medium {abort ? "btn_grey_grey" : "btn_darkblue_white_innerfade"}"
                class:btn_disabled={!abort && !step} aria-disabled={!abort && !step} {onclick}>
            <span>
                {#if abort}
                    Stop
                {:else if step}
                    Load {step} ({requests.toLocaleString("en-US")} {requests === 1 ? "request" : "requests"}{formatDuration(requests)})
                {:else}
                    All loaded
                {/if}
            </span>
        </button>
        <span role="status">
            {#if progress}
                {progress}.{abort?.signal.aborted ? "" : " Keep this page open, a reload stops it."}
            {:else if step === "prices" && unchecked.length > 0}
                Bids can be loaded once all prices are.
            {/if}
        </span>
    </div>

    {#if limitedUntil !== null}
        <div class="error" role="alert">{new RateLimitError(limitedUntil).message}</div>
    {:else if error}
        <div class="error" role="alert">{error}</div>
    {/if}

    <div class="bar">
        <input type="search" placeholder="Search by game" aria-label="Search by game" bind:value={search}>
        <label><input type="checkbox" bind:checked={profitableOnly}> Profitable only</label>
    </div>

    <div class="scroll">
        <table>
            <thead>
                <tr>
                    {#each Columns as {key, label, title} (key)}
                        <th class:number={key !== "name"} {title}
                            aria-sort={key !== sortColumn ? undefined : isDescending ? "descending" : "ascending"}>
                            <button type="button" class="sort" class:active={key === sortColumn} onclick={() => sortBy(key)}>
                                {label}<span class="arrow" aria-hidden="true">{key !== sortColumn ? "" : isDescending ? "▼" : "▲"}</span>
                            </button>
                        </th>
                    {/each}
                </tr>
            </thead>
            <tbody>
                {#each shown.slice(0, limit) as row (row.appid)}
                    <tr>
                        <td>
                            <div class="name">
                                <a class="market btn_grey_grey btn_small_thin" href={getMarketUrl(row.appid, row.hash, row.status === "not-found")}
                                   target="_blank" rel="noopener" aria-label="Market page of {row.name}'s booster pack"><span>Market</span></a>
                                <div>
                                    <button type="button" class="game" title="Select this game in the form above" onclick={() => pick(row)}>{row.name}</button>
                                    {#if row.availableAt !== null}
                                        <span class="note">Crafted already.{row.availableAt ? ` Available again ${row.availableAt}.` : ""}</span>
                                    {/if}
                                </div>
                            </div>
                        </td>
                        <td class="number">{row.gems.toLocaleString("en-US")}</td>
                        <td class="number">{@render packPrice(row.cost)}</td>
                        <td class="number">{row.forSale?.toLocaleString("en-US") ?? ""}</td>
                        <td class="number">{row.wanted?.toLocaleString("en-US") ?? ""}</td>
                        <td class="number">
                            {#if row.sold !== null}
                                {row.sold.toLocaleString("en-US")}
                                {#if row.soldRecently !== null}
                                    <div class="note">{row.soldRecently.toLocaleString("en-US")} in 30 days</div>
                                {/if}
                            {/if}
                        </td>
                        <td class="number">{@render packPrice(row.received)}</td>
                        <td class="number" class:profit={(row.profit ?? 0) > 0}>
                            {#if row.profit !== null}
                                {formatProfit(row.profit, currency)}
                            {:else if row.status === "unchecked"}
                                <span class="note">Bids not loaded</span>
                            {:else if row.status === "no-profit"}
                                <span class="note">No profit</span>
                            {:else if row.status === "no-bids"}
                                <span class="note">No bids</span>
                            {:else if row.status === "closed"}
                                <span class="note" title="This pack can no longer be bought or sold on the market.">Can't be sold</span>
                            {:else if row.status === "not-found"}
                                <span class="note" title="Steam has no market page with this name. The game may have been renamed.">Not found</span>
                            {/if}
                        </td>
                        <td class="number" class:profit={(row.listProfit ?? 0) > 0}>
                            {#if row.listProfit !== null && row.listPrice !== null}
                                {formatProfit(row.listProfit, currency)}
                                <div class="note">at {new Price(row.listPrice / 100, currency).toString()}</div>
                                <div class="note">{formatPerCard(row.listPrice / 100, currency)}</div>
                            {/if}
                        </td>
                    </tr>
                {:else}
                    <tr>
                        <td colspan="9">
                            {#if search.trim()}
                                No games match. Clear the search{profitableOnly ? " or untick Profitable only" : ""} to see more.
                            {:else if step}
                                No profit found yet. Load {step} to check more packs.
                            {:else}
                                No pack makes a profit at the moment.
                            {/if}
                        </td>
                    </tr>
                {/each}
            </tbody>
        </table>
    </div>

    {#if shown.length > limit}
        <button type="button" class="btn_grey_grey btn_medium more" onclick={() => limit += PageSize}>
            <span>Show {Math.min(PageSize, shown.length - limit)} more</span>
        </button>
    {/if}
</section>


<style>
    section {
        clear: both;
        margin-top: 20px;
        padding: 16px;
        background: rgba(0, 0, 0, 0.3);
        color: #dfe3e6;
        font-size: 14px;
    }

    h3 {
        margin: 0;
        color: #ffffff;
        font-size: 16px;
    }

    p {
        margin: 4px 0 12px;
    }

    .bar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px 16px;
        margin-bottom: 12px;
    }

    .bar label {
        display: flex;
        align-items: center;
        gap: 6px;
        cursor: pointer;
    }

    input[type="search"] {
        width: 220px;
        padding: 6px 8px;
        border: 1px solid #000000;
        border-radius: 3px;
        background: #1b1d22;
        color: #dfe3e6;
        font: inherit;
    }

    .error {
        margin-bottom: 12px;
        padding: 10px;
        border-left: 3px solid #ff7b7b;
        background: #1b1d22;
        color: #ffb3b3;
    }

    .scroll {
        overflow-x: auto;
    }

    table {
        width: 100%;
        border-collapse: collapse;
    }

    th, td {
        padding: 5px 8px;
        text-align: left;
    }

    th {
        color: #acb2b8;
        font-weight: normal;
    }

    .sort {
        display: inline-flex;
        align-items: center;
        padding: 0;
        border: 0;
        background: none;
        color: inherit;
        font: inherit;
        text-align: inherit;
        vertical-align: top;
        cursor: pointer;
    }

    /* The arrow is on the left of the numbers' names, so those stay above their numbers */
    .number .sort {
        flex-direction: row-reverse;
    }

    .sort:hover, .sort.active {
        color: #ffffff;
    }

    .arrow {
        width: 14px;
        font-size: 10px;
        text-align: center;
    }

    tbody tr {
        border-top: 1px solid #32363f;
    }

    .number {
        text-align: right;
    }

    td.number {
        white-space: nowrap;
    }

    .name {
        display: flex;
        align-items: center;
        gap: 8px;
    }

    .market {
        flex: none;
    }

    .game {
        padding: 0;
        border: 0;
        background: none;
        color: #66c0f4;
        font: inherit;
        text-align: left;
        cursor: pointer;
    }

    .game:hover {
        text-decoration: underline;
    }

    .note {
        color: #acb2b8;
    }

    .profit {
        color: #a4d007;
    }

    .more {
        display: block;
        margin: 12px auto 0;
    }
</style>
