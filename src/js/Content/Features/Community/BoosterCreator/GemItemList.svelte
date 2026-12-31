<script lang="ts">
    import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
    import Price from "@Content/Modules/Currency/Price";
    import {restoreChoices, saveChoices} from "@Content/Features/Community/BoosterCreator/choices";
    import LoadBar from "@Content/Features/Community/BoosterCreator/LoadBar.svelte";
    import {getBadgeUrl, getMarketUrl, PacksChanged, type Pack} from "@Content/Features/Community/BoosterCreator/packList";
    import getGemRows, {getMaxPrice, getUsualFoilGems, UsualMaxGems, type GemRow} from "@Content/Features/Community/BoosterCreator/gemList";
    import {SackHash} from "@Content/Modules/Market/GemCosts";
    import GemItems, {GamesPerSearch, TypesPerPage, type GemItem, type GemItemKind} from "@Content/Modules/Market/GemItems";
    import GemTypeValues, {isFoilHash, type TGemType} from "@Content/Modules/Market/GemTypeValues";
    import MarketBids, {type TMarketBid} from "@Content/Modules/Market/MarketBids";
    import {formatProfit, getGemsCost} from "@Content/Modules/Market/profit";
    import {onMount} from "svelte";

    const ChoicesKey = "as_gem_items";
    const PageSize = 100;
    const RequestDelay = 2000;
    const SearchesPerBatch = 4; // about, games leave the search once they're found

    interface Props {
        packs: Pack[],
        hasShared: boolean // several accounts can craft some of them
    }

    let { packs, hasShared }: Props = $props();

    const currency = CurrencyManager.storeCurrency;

    let sack: TMarketBid|null = $state.raw(null); // stays when it expires, so the results stay too
    let isSackCurrent: boolean = $state(false);
    let itemsOf: Record<GemItemKind, Map<number, GemItem>> = $state.raw({items: new Map(), foils: new Map()});
    let saved: Record<string, number> = $state.raw({}); // gems by market hash
    let foilGems: ReadonlyMap<number, number> = $state.raw(new Map()); // by game, all of its foil cards give the same
    let types: Record<string, TGemType> = $state.raw({}); // of items whose gems are still missing
    let failed: ReadonlySet<string> = $state.raw(new Set()); // Steam didn't say, asked again after a while

    const choices = restoreChoices(ChoicesKey, {search: "", cheaperOnly: true, limit: PageSize, kind: "items" as GemItemKind});
    let kind: GemItemKind = $state(choices.kind);
    let search: string = $state(choices.search);
    let cheaperOnly: boolean = $state(choices.cheaperOnly);
    let limit: number = $state(choices.limit);
    $effect(() => saveChoices(ChoicesKey, {search, cheaperOnly, limit, kind}));
    let isLoading: boolean = $state(false);

    const items = $derived(itemsOf[kind]);
    const gems = $derived.by((): Record<string, number> => {
        if (kind === "items") { // a foil card gives far more than the other items of its game
            return Object.fromEntries(Object.entries(saved).filter(([hash]) => !isFoilHash(hash)));
        }
        const result: Record<string, number> = Object.fromEntries(Array.from(foilGems, ([appid, value]) => [`${appid}-`, value]));
        for (const [appid, {hash}] of items) {
            const value = hash === null ? undefined : saved[hash] ?? foilGems.get(appid);
            if (value !== undefined) {
                result[hash!] = value;
            }
        }
        return result;
    });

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

    const countOf = (amount: number, unit: string) => `${amount.toLocaleString("en-US")} ${unit}${amount === 1 ? "" : "s"}`;
    const what = $derived(step === "prices" ? `prices for ${countOf(unpriced.length, "game")}`
        : step === "gem values" ? `gem values for ${countOf(unchecked.length, "item")}` : "gem price");
    const leftOut = $derived.by(() => {
        if (step !== "prices" && step !== "gem values") {
            return "";
        }
        const saved = rows.filter(({appid}) => items.has(appid)).length;
        return [
            step === "gem values" ? "Items with a saved gem value are left out."
                : saved > 0 ? `${countOf(saved, "game")} with a saved price ${saved === 1 ? "is" : "are"} left out.` : "",
            step === "prices" && !isSackCurrent ? "One of the requests is for the gem price." : "",
            hasShared ? "A game that several accounts can craft counts once." : ""
        ].filter(Boolean).join(" ");
    });

    async function loadSaved(): Promise<void> {
        const [savedItems, savedFoils, savedFoilGems, savedGems, savedTypes, savedUnknown, savedSack] = await Promise.all([
            GemItems.getSaved(),
            GemItems.getSaved("foils"),
            GemTypeValues.getFoils(),
            GemItems.getGems(),
            GemItems.getTypes(),
            GemItems.getUnknown(),
            MarketBids.getSaved(753, SackHash)
        ]);
        itemsOf = {items: savedItems, foils: savedFoils};
        foilGems = savedFoilGems;
        saved = savedGems;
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

        // The games with the dearest items first, so that those of one search have about the same limit
        const packGems = new Map(packs.map(pack => [pack.appid, pack.gems]));
        const missing = unpriced
            .map(({appid, gems}) => ({appid, maxPrice: getMaxPrice(gems ?? (kind === "foils" ? getUsualFoilGems(packGems.get(appid)!) : UsualMaxGems), sack!)}))
            .sort((a, b) => kind === "foils" ? b.maxPrice - a.maxPrice : 0);
        for (let i = 0; i < missing.length; i += GamesPerSearch) {
            const batch = missing.slice(i, i + GamesPerSearch);
            // One limit for all of them, except for foil cards: how many gems those give differs more between games
            const highest = Math.max(...batch.map(({maxPrice}) => maxPrice));
            const maxPrices = new Map(batch.map(({appid, maxPrice}) => [appid, kind === "foils" ? maxPrice : highest]));
            await GemItems.loadCheapest(kind, maxPrices, {delay: RequestDelay, signal}, left => {
                report(`Loading prices, ${missing.length - i - batch.length + left} of ${missing.length} games left`);
            });
            itemsOf = {...itemsOf, [kind]: await GemItems.getSaved(kind)};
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
                [saved, foilGems, types, failed] = await Promise.all([GemItems.getGems(), GemTypeValues.getFoils(), GemItems.getTypes(), GemItems.getUnknown()]);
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


<div class="bar" role="radiogroup" aria-label="Items to turn into gems">
    <label><input type="radio" name="as-gem-kind" value="items" bind:group={kind} disabled={isLoading}> Backgrounds and emoticons</label>
    <label><input type="radio" name="as-gem-kind" value="foils" bind:group={kind} disabled={isLoading}> Foil cards</label>
</div>

<p>
    The cheapest {kind === "foils" ? "foil card" : "background or emoticon"} of each game in your list, by what 1,000 gems cost when you get them from it.
    {#if sack && sack.lowestListing > 0}
        A Sack of Gems costs {format(sack.lowestListing)}.
        {#if kind === "foils"}
            Foil cards that cost more than a third of the gems in their booster pack aren't checked, unless their gem value is known.
        {:else}
            Items over {format(getMaxPrice(UsualMaxGems, sack))}, the price of {UsualMaxGems} gems, aren't checked.
        {/if}
    {/if}
    You can turn an item into gems right after buying it, only selling and trading it has to wait.
    Gems from an item you can't trade yet may have to wait as well, and so may a booster pack made from them.
    Prices are saved for an hour. Gem values are saved for good, so the first time takes the longest.
</p>

<LoadBar {step} {what} {requests} {leftOut} delay={RequestDelay} {load} {onloaded}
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
                        <div class="name">
                            <a class="market btn_grey_grey btn_small_thin" href={getBadgeUrl(row.appid)}
                               target="_blank" rel="noopener" aria-label="Badge page of {row.name}"><span>Badge</span></a>
                            <div>
                                {#if row.hash}
                                    <a class="item" href={getMarketUrl(row.appid, row.hash, false)} target="_blank" rel="noopener">{getName(row)}</a>
                                    <div class="note">{row.name}</div>
                                {:else}
                                    {row.name}
                                    <div class="note">
                                        {row.status === "too-few" ? `${kind === "foils" ? "Foil cards" : "Items"} only give ${row.gems} gems` : row.status === "unpriced" ? "Prices not loaded" : "No item is cheap enough"}
                                    </div>
                                {/if}
                            </div>
                        </div>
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
                        <td class="number" data-label="Saved per 1,000" class:profit={row.isCheaper}>
                            {row.saved === null ? "" : formatProfit(row.saved, currency)}
                            {#if kind === "foils" && row.isCheaper && sack}
                                <div class="note">{formatProfit(getGemsCost(row.gems!, sack.lowestListing) - row.price, currency)} for this card</div>
                            {/if}
                        </td>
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
    <p class="note">{tooFew.toLocaleString("en-US")} {tooFew === 1 ? "game is" : "games are"} left out. Their {kind === "foils" ? "foil cards" : "items"} give too few gems at any price.</p>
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

    .name {
        display: flex;
        align-items: center;
        gap: 8px;
    }

    .market {
        flex: none;
    }

    .item {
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
