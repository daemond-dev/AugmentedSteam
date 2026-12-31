<script lang="ts">
    import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
    import Price from "@Content/Modules/Currency/Price";
    import {restoreChoices, saveChoices} from "@Content/Features/Community/BoosterCreator/choices";
    import LoadBar from "@Content/Features/Community/BoosterCreator/LoadBar.svelte";
    import {getMarketUrl, PacksChanged, type Pack} from "@Content/Features/Community/BoosterCreator/packList";
    import getGemRows, {getMaxPrice, UsualMaxGems, type GemRow} from "@Content/Features/Community/BoosterCreator/gemList";
    import {SackHash} from "@Content/Modules/Market/GemCosts";
    import GemItems, {GamesPerSearch, TypesPerPage, type GemItem} from "@Content/Modules/Market/GemItems";
    import type {TGemType} from "@Content/Modules/Market/GemTypeValues";
    import MarketBids, {type TMarketBid} from "@Content/Modules/Market/MarketBids";
    import {formatProfit} from "@Content/Modules/Market/profit";
    import {onMount} from "svelte";

    const ChoicesKey = "as_gem_items";
    const PageSize = 100;
    const RequestDelay = 2000;
    const SearchesPerBatch = 4; // about, games leave the search once they're found

    interface Props {
        packs: Pack[]
    }

    let { packs }: Props = $props();

    const currency = CurrencyManager.storeCurrency;

    let sack: TMarketBid|null = $state.raw(null); // stays when it expires, so the results stay too
    let isSackCurrent: boolean = $state(false);
    let items: Map<number, GemItem> = $state.raw(new Map());
    let gems: Record<string, number> = $state.raw({});
    let types: Record<string, TGemType> = $state.raw({}); // of items whose gems are still missing
    let failed: ReadonlySet<string> = $state.raw(new Set()); // Steam didn't say, asked again after a while

    const choices = restoreChoices(ChoicesKey, {search: "", cheaperOnly: true, limit: PageSize});
    let search: string = $state(choices.search);
    let cheaperOnly: boolean = $state(choices.cheaperOnly);
    let limit: number = $state(choices.limit);
    $effect(() => saveChoices(ChoicesKey, {search, cheaperOnly, limit}));
    let isLoading: boolean = $state(false);

    const rows = $derived(getGemRows(packs, {items, gems, sack}));
    const shown = $derived(rows.filter(({name, isCheaper}) =>
        name.toLowerCase().includes(search.trim().toLowerCase()) && (!cheaperOnly || isCheaper)
    ));
    const unpriced = $derived(rows.filter(({appid, status}) => status === "unpriced" && !items.has(appid)));
    const unchecked = $derived(rows.filter(({status, hash}) => status === "unchecked" && !failed.has(hash!)));
    const unknown = $derived(rows.filter(({status, hash}) => status === "unchecked" && failed.has(hash!)).length);
    const tooFew = $derived(rows.filter(({status}) => status === "too-few").length);

    // How many prices are needed depends on the price of gems, unless none of the games were checked yet
    const isSackFirst = $derived(!isSackCurrent && (unpriced.length === 0 || Object.keys(gems).length > 0));

    const step = $derived(isSackFirst ? "gem price" : !isSackCurrent || unpriced.length > 0 ? "prices" : unchecked.length > 0 ? "gem values" : null);
    const requests = $derived(step === "gem price" ? 1 : step === "prices"
        ? Math.ceil(unpriced.length / GamesPerSearch) * SearchesPerBatch + (isSackCurrent ? 0 : 1)
        : unchecked.length + Math.ceil(unchecked.filter(({hash}) => !types[hash!]).length / TypesPerPage));

    async function loadSaved(): Promise<void> {
        const [savedItems, savedGems, savedTypes, savedUnknown, savedSack] = await Promise.all([
            GemItems.getSaved(),
            GemItems.getGems(),
            GemItems.getTypes(),
            GemItems.getUnknown(),
            MarketBids.getSaved(753, SackHash)
        ]);
        items = savedItems;
        gems = savedGems;
        types = savedTypes;
        failed = savedUnknown;
        isSackCurrent = savedSack?.currency === currency;
        sack = isSackCurrent ? savedSack : sack;
    }

    async function loadSack(signal: AbortSignal, report: (text: string) => void): Promise<void> {
        report("Loading the price of gems");
        const loaded = await MarketBids.getSavedOrFetch(753, SackHash, undefined, {currency, delay: RequestDelay, signal});
        if (loaded.currency !== currency) {
            throw new Error(`The gem price isn't in ${currency}`);
        }
        await loadSaved();
    }

    async function loadPrices(signal: AbortSignal, report: (text: string) => void): Promise<void> {
        if (!isSackCurrent) {
            await loadSack(signal, report);
        }

        const missing = unpriced;
        for (let i = 0; i < missing.length; i += GamesPerSearch) {
            const batch = missing.slice(i, i + GamesPerSearch);
            const maxPrice = Math.max(...batch.map(({gems}) => getMaxPrice(gems ?? UsualMaxGems, sack!)));
            await GemItems.loadCheapest(batch.map(({appid}) => appid), maxPrice, {delay: RequestDelay, signal}, left => {
                report(`Loading prices, ${missing.length - i - batch.length + left} of ${missing.length} games left`);
            });
            items = await GemItems.getSaved();
        }
    }

    /** The cheapest items come first, those are the most likely to be worth it */
    async function loadGems(signal: AbortSignal, report: (text: string) => void): Promise<void> {
        const missing = unchecked.map(({hash}) => hash!);
        let request = 0;
        const progress = {
            failed: [] as string[],
            onrequest: () => {
                report(`Loading gem values, request ${request + 1} of ${request + requests}`); // the ones sent and the ones left
                request++;
            },
            onsaved: async() => {
                [gems, types, failed] = await Promise.all([GemItems.getGems(), GemItems.getTypes(), GemItems.getUnknown()]);
            }
        };
        for (const hashes of [missing.filter(hash => types[hash]), missing.filter(hash => !types[hash])]) {
            for (let i = 0; i < hashes.length; i += TypesPerPage) {
                signal.throwIfAborted();
                report("Loading gem values"); // could be waiting for another tab
                await GemItems.loadGems(hashes.slice(i, i + TypesPerPage), {delay: RequestDelay, signal}, progress);
            }
        }
        if (progress.failed.length > 0) {
            throw new Error("Failed to load the last gem values");
        }
    }

    async function load(signal: AbortSignal, report: (text: string) => void): Promise<void> {
        await (step === "gem price" ? loadSack : step === "prices" ? loadPrices : loadGems)(signal, report);
    }

    async function onloaded(): Promise<void> {
        await loadSaved().catch(e => console.error(e));
        window.dispatchEvent(new Event(PacksChanged)); // the price of gems could be new
    }

    function format(amount: number): string {
        return new Price(amount / 100, currency).toString();
    }

    function getName({hash}: GemRow): string {
        return hash!.slice(hash!.indexOf("-") + 1);
    }

    onMount(() => {
        const refresh = () => {
            if (!isLoading && document.visibilityState === "visible") {
                loadSaved().catch(e => console.error(e));
            }
        };
        refresh();
        document.addEventListener("visibilitychange", refresh);
        window.addEventListener(PacksChanged, refresh);
        const timer = setInterval(refresh, 60 * 1000);
        return () => {
            clearInterval(timer);
            document.removeEventListener("visibilitychange", refresh);
            window.removeEventListener(PacksChanged, refresh);
        };
    });
</script>


<p>
    The cheapest background or emoticon of each game in your list, by what 1,000 gems cost when you get them from it.
    {#if sack && sack.lowestListing > 0}
        A Sack of Gems costs {format(sack.lowestListing)}.
        Items over {format(getMaxPrice(UsualMaxGems, sack))}, the price of {UsualMaxGems} gems, aren't checked.
    {/if}
    You can turn an item into gems right after buying it, only selling and trading it has to wait.
    Prices are saved for an hour. Gem values are saved for good, so the first time takes the longest.
</p>

<LoadBar {step} {requests} delay={RequestDelay} {load} {onloaded}
         note={unknown > 0 ? `Steam gave no gem value for ${unknown} ${unknown === 1 ? "item" : "items"}. You can try again in about half an hour.` : ""} bind:isLoading />

<div class="bar">
    <input type="search" placeholder="Search by game" aria-label="Search by game" bind:value={search}>
    <label><input type="checkbox" bind:checked={cheaperOnly}> Cheaper than a sack only</label>
</div>

<div class="scroll">
    <table class="gems">
        <thead>
            <tr>
                <th>Item</th>
                <th class="number">For sale</th>
                <th class="number">Price</th>
                <th class="number">Gems</th>
                <th class="number">Per 1,000 gems</th>
                <th class="number" title="Compared to the lowest listing of a Sack of Gems">Saved per 1,000</th>
                <th class="number" title="After fees, from selling the gems as a sack at its lowest listing">Profit if sold as a sack</th>
            </tr>
        </thead>
        <tbody>
            {#each shown.slice(0, limit) as row (row.appid)}
                <tr>
                    <td>
                        {#if row.hash}
                            <a href={getMarketUrl(row.appid, row.hash, false)} target="_blank" rel="noopener">{getName(row)}</a>
                            <div class="note">{row.name}</div>
                        {:else}
                            {row.name}
                            <div class="note">
                                {row.status === "too-few" ? `Items only give ${row.gems} gems` : row.status === "unpriced" ? "Prices not loaded" : "No item is cheap enough"}
                            </div>
                        {/if}
                    </td>
                    {#if row.hash}
                        <td class="number" data-label="For sale">{row.forSale?.toLocaleString("en-US") ?? ""}</td>
                        <td class="number" data-label="Price">{format(row.price)}</td>
                        <td class="number" data-label="Gems">
                            {#if row.status !== "unchecked"}
                                {row.gems}
                            {:else}
                                <span class="note">{failed.has(row.hash) ? "Not known" : "Not loaded"}</span>
                            {/if}
                        </td>
                        <td class="number" data-label="Per 1,000 gems">{row.perSack === null ? "" : format(row.perSack)}</td>
                        <td class="number" data-label="Saved per 1,000" class:profit={row.isCheaper}>{row.saved === null ? "" : formatProfit(row.saved, currency)}</td>
                        <td class="number" data-label="Profit if sold as a sack" class:profit={(row.sackProfit ?? 0) > 0}>
                            {row.sackProfit === null ? "" : formatProfit(row.sackProfit, currency)}
                        </td>
                    {:else}
                        <td colspan="6"></td>
                    {/if}
                </tr>
            {:else}
                <tr>
                    <td colspan="7">
                        {#if search.trim()}
                            No games match. Clear the search{cheaperOnly ? " or untick Cheaper than a sack only" : ""} to see more.
                        {:else if step}
                            Nothing found yet. Load {step} to check more games.
                        {:else if unknown > 0}
                            Nothing found yet. Some gem values are missing.
                        {:else}
                            No item is cheaper than a Sack of Gems at the moment.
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

{#if cheaperOnly && tooFew > 0}
    <p class="note">{tooFew.toLocaleString("en-US")} {tooFew === 1 ? "game is" : "games are"} left out. Their items give too few gems at any price.</p>
{/if}


<style>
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
    }

    a {
        color: #66c0f4;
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
