<script lang="ts">
    import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
    import Price from "@Content/Modules/Currency/Price";
    import {SackHash} from "@Content/Modules/Market/GemCosts";
    import ItemPrices, {getPackPrices, PacksPerSearch} from "@Content/Modules/Market/ItemPrices";
    import MarketBids, {type TMarketBid} from "@Content/Modules/Market/MarketBids";
    import {formatProfit} from "@Content/Modules/Market/profit";
    import {RateLimitError} from "@Content/Modules/Market/SteamQueue";
    import getPackRows, {type Pack, type PackRow} from "@Content/Features/Community/BoosterCreator/packList";
    import {onMount} from "svelte";

    const CommunityAppid = 753;
    const PageSize = 100;
    const RequestDelay = 2000; // there can be many, Steam blocks more than about 50 a minute

    interface Props {
        packs: Pack[]
    }

    let { packs }: Props = $props();

    const currency = CurrencyManager.storeCurrency;

    let prices: ReturnType<typeof getPackPrices> = $state.raw(new Map());
    let bids: Record<string, TMarketBid> = $state.raw({});
    let sack: TMarketBid|null = $state.raw(null);

    let search: string = $state("");
    let profitableOnly: boolean = $state(false);
    let limit: number = $state(PageSize);
    let progress: string|null = $state(null);
    let error: string|null = $state(null);
    let abort: AbortController|null = $state.raw(null);

    const rows = $derived(getPackRows(packs, prices, bids, sack));
    const shown = $derived(rows.filter(({name, profit}) =>
        name.toLowerCase().includes(search.trim().toLowerCase()) && (!profitableOnly || (profit ?? 0) > 0)
    ));

    const unpriced = $derived(packs.filter(({appid}) => !prices.has(appid)));
    const unchecked = $derived(rows.filter(({status}) => status === "unchecked"));
    const unlisted = $derived(rows.filter(({status}) => status === "no-listings").length);

    const step = $derived(unpriced.length > 0 || !sack ? "prices" : unchecked.length > 0 ? "bids" : null);
    const requests = $derived(step === "prices"
        ? Math.ceil(unpriced.length / PacksPerSearch) + (sack ? 0 : 1)
        : unchecked.length);

    async function loadSaved(): Promise<void> {
        const [savedPrices, savedBids] = await Promise.all([
            ItemPrices.getSaved(),
            MarketBids.getAllSaved(CommunityAppid)
        ]);
        prices = getPackPrices(savedPrices);
        bids = savedBids;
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
                .map(({appid, name}) => ({appid, hash: `${appid}-${name} Booster Pack`}));
            await ItemPrices.loadPacks(batch, RequestDelay, signal);
            await loadSaved();
        }
    }

    /** The ones that could make the most come first */
    async function loadBids(signal: AbortSignal): Promise<void> {
        const missing = unchecked;
        for (const [i, {hash}] of missing.entries()) {
            signal.throwIfAborted();
            progress = `Loading bids, request ${i + 1} of ${missing.length}`;
            const bid = await MarketBids.getSavedOrFetch(CommunityAppid, hash, undefined, {currency, delay: RequestDelay, signal});
            if (bid.currency !== currency) {
                throw new Error(`The bid isn't in ${currency}`);
            }
            bids = {...bids, [hash]: bid};
        }
    }

    async function load(): Promise<void> {
        const controller = new AbortController();
        const isPrices = step === "prices";
        abort = controller;
        error = null;
        try {
            await (isPrices ? loadPrices(controller.signal) : loadBids(controller.signal));
        } catch (e) {
            if (!controller.signal.aborted) {
                console.error(e);
                error = e instanceof RateLimitError
                    ? e.message
                    : `Couldn't load all ${isPrices ? "prices" : "bids"}. Wait a minute, then try again.`;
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
        const minutes = Math.round(requests * RequestDelay / 60_000);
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
        const timer = setInterval(refresh, 60 * 1000); // prices expire
        return () => {
            clearInterval(timer);
            document.removeEventListener("visibilitychange", refresh);
        };
    });
</script>


<section aria-labelledby="as-pack-profit">
    <h3 id="as-pack-profit">Profit by booster pack</h3>
    <p>Profit is the highest bid after fees, minus the price of the gems. Prices are saved for an hour.</p>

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
        {#if unlisted > 0}
            <span>{unlisted.toLocaleString("en-US")} {unlisted === 1 ? "pack isn't" : "packs aren't"} for sale, so {unlisted === 1 ? "its bids aren't" : "their bids aren't"} checked.</span>
        {/if}
    </div>

    <div class="scroll">
        <table>
            <thead>
                <tr>
                    <th>Game</th>
                    <th class="number">Gems</th>
                    <th class="number">Cost</th>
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
                            {:else if row.status === "no-listings"}
                                <span class="note">Not for sale</span>
                            {/if}
                        </td>
                    </tr>
                {:else}
                    <tr>
                        <td colspan="5">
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
