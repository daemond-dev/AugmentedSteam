<script lang="ts">
    import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
    import Price from "@Content/Modules/Currency/Price";
    import {SackHash} from "@Content/Modules/Market/GemCosts";
    import ItemPrices, {PacksPerSearch, type PackPrice} from "@Content/Modules/Market/ItemPrices";
    import MarketBids, {ItemNotFoundError, type TMarketBid} from "@Content/Modules/Market/MarketBids";
    import {formatProfit} from "@Content/Modules/Market/profit";
    import SoldCounts from "@Content/Modules/Market/SoldCounts";
    import {RateLimitError} from "@Content/Modules/Market/SteamQueue";
    import getPackRows, {getPackHash, PacksChanged, type Pack, type PackRow} from "@Content/Features/Community/BoosterCreator/packList";
    import {onMount} from "svelte";

    const CommunityAppid = 753;
    const PageSize = 100;
    const RequestDelay = 2000; // there can be many, Steam blocks more than about 50 a minute
    const SalesDelay = 3500; // Steam is said to allow fewer of these, about 20 a minute
    const MaxMisses = 5; // in a row, by then something else is wrong

    interface Props {
        packs: Pack[],
        country: string
    }

    let { packs, country }: Props = $props();

    const currency = CurrencyManager.storeCurrency;

    let prices: Map<number, PackPrice> = $state.raw(new Map());
    let bids: Record<string, TMarketBid> = $state.raw({});
    let sold: Record<string, number> = $state.raw({});
    let notFound: ReadonlySet<string> = $state.raw(new Set());
    let sack: TMarketBid|null = $state.raw(null);

    let search: string = $state("");
    let profitableOnly: boolean = $state(false);
    let limit: number = $state(PageSize);
    let progress: string|null = $state(null);
    let error: string|null = $state(null);
    let abort: AbortController|null = $state.raw(null);

    const rows = $derived(getPackRows(packs, {prices, bids, sold, notFound, sack}));
    const shown = $derived(rows.filter(({name, profit}) =>
        name.toLowerCase().includes(search.trim().toLowerCase()) && (!profitableOnly || (profit ?? 0) > 0)
    ));

    const unpriced = $derived(packs.filter(({appid}) => !prices.has(appid)));
    const unchecked = $derived(rows.filter(({status}) => status === "unchecked"));
    const withoutSales = $derived(rows.filter(({profit, sold}) => (profit ?? 0) > 0 && sold === null));

    const step = $derived(unpriced.length > 0 || !sack ? "prices" : unchecked.length > 0 ? "bids" : withoutSales.length > 0 ? "sales" : null);
    const requests = $derived(step === "prices"
        ? Math.ceil(unpriced.length / PacksPerSearch) + (sack ? 0 : 1)
        : step === "bids" ? unchecked.length : withoutSales.length);

    async function loadSaved(): Promise<void> {
        const [savedPrices, savedBids, savedSold] = await Promise.all([
            ItemPrices.getSavedPacks(),
            MarketBids.getAllSaved(CommunityAppid),
            SoldCounts.getAllSaved(CommunityAppid)
        ]);
        prices = savedPrices;
        bids = savedBids;
        sold = savedSold;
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
        let misses = 0;
        for (const [i, {hash}] of missing.entries()) {
            signal.throwIfAborted();
            progress = `Loading bids, request ${i + 1} of ${missing.length}`;
            let bid: TMarketBid;
            try {
                bid = await MarketBids.getSavedOrFetch(CommunityAppid, hash, undefined, {currency, delay: RequestDelay, signal});
            } catch (e) {
                // A renamed game's pack has a different name, that's only known when one is for sale
                if (!(e instanceof ItemNotFoundError) || ++misses === MaxMisses) {
                    throw e;
                }
                notFound = new Set([...notFound, hash]);
                continue;
            }
            misses = 0;
            if (bid.currency !== currency) {
                throw new Error(`The bid isn't in ${currency}`);
            }
            bids = {...bids, [hash]: bid};
        }
    }

    /** Only for packs with a profit, it's another request for each */
    async function loadSales(signal: AbortSignal): Promise<void> {
        const missing = withoutSales;
        for (const [i, {hash}] of missing.entries()) {
            signal.throwIfAborted();
            progress = `Loading sales, request ${i + 1} of ${missing.length}`;
            const count = await SoldCounts.getSavedOrFetch(CommunityAppid, hash, country, {delay: SalesDelay, signal});
            sold = {...sold, [hash]: count};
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
            if (!controller.signal.aborted) {
                console.error(e);
                error = e instanceof RateLimitError
                    ? e.message
                    : `Couldn't load all ${loading}. Wait a minute, then try again.`;
            }
        }
        await loadSaved().catch(e => console.error(e));
        progress = null;
        abort = null;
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


<section aria-labelledby="as-pack-profit">
    <h3 id="as-pack-profit">Profit by booster pack</h3>
    <p>Profit is the highest bid after fees, minus the price of the gems. Prices are saved for an hour. Sales are only loaded for packs with a profit.</p>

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
        <span role="status">{progress ?? ""}</span>
    </div>

    {#if error}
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
                    <th>Game</th>
                    <th class="number">Gems</th>
                    <th class="number">Cost</th>
                    <th class="number">For sale</th>
                    <th class="number" title="How many copies people want to buy, at any price">Wanted</th>
                    <th class="number">Sold in 24 hours</th>
                    <th class="number">You receive</th>
                    <th class="number">Profit</th>
                </tr>
            </thead>
            <tbody>
                {#each shown.slice(0, limit) as row (row.appid)}
                    <tr>
                        <td>
                            <button type="button" class="game" title="Select this game in the form above" onclick={() => pick(row)}>{row.name}</button>
                            {#if row.availableAt !== null}
                                <span class="note">Crafted already.{row.availableAt ? ` Available again ${row.availableAt}.` : ""}</span>
                            {/if}
                        </td>
                        <td class="number">{row.gems.toLocaleString("en-US")}</td>
                        <td class="number">{row.cost === null ? "" : new Price(row.cost / 100, currency).toString()}</td>
                        <td class="number">{row.forSale?.toLocaleString("en-US") ?? ""}</td>
                        <td class="number">{row.wanted?.toLocaleString("en-US") ?? ""}</td>
                        <td class="number">{row.sold?.toLocaleString("en-US") ?? ""}</td>
                        <td class="number">{row.received === null ? "" : new Price(row.received / 100, currency).toString()}</td>
                        <td class="number" class:profit={(row.profit ?? 0) > 0}>
                            {#if row.profit !== null}
                                {formatProfit(row.profit, currency)}
                            {:else if row.status === "unchecked"}
                                <span class="note">Bids not loaded</span>
                            {:else if row.status === "no-profit"}
                                <span class="note">No profit</span>
                            {:else if row.status === "no-bids"}
                                <span class="note">No bids</span>
                            {:else if row.status === "not-found"}
                                <span class="note" title="Steam has no market page with this name. The game may have been renamed.">Not found</span>
                            {/if}
                        </td>
                    </tr>
                {:else}
                    <tr>
                        <td colspan="8">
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

    tbody tr {
        border-top: 1px solid #32363f;
    }

    .number {
        text-align: right;
        white-space: nowrap;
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
