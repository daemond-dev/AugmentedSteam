<script lang="ts">
    import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
    import Price from "@Content/Modules/Currency/Price";
    import {restoreChoices, saveChoices} from "@Content/Features/Community/BoosterCreator/choices";
    import LoadBar from "@Content/Features/Community/BoosterCreator/LoadBar.svelte";
    import {getBadgeUrl, getMarketUrl, PacksChanged, type Pack} from "@Content/Features/Community/BoosterCreator/packList";
    import getGemRows, {getMaxPrice, getUsualFoilGems, UsualMaxGems, type GemRow} from "@Content/Features/Community/BoosterCreator/gemList";
    import {formatAge, isOld, StaleAges} from "@Content/Modules/Market/age";
    import {SackHash} from "@Content/Modules/Market/GemCosts";
    import GemItems, {GamesPerSearch, TypesPerPage, type GemItem, type GemItemKind} from "@Content/Modules/Market/GemItems";
    import GemTypeValues, {isFoilHash, type TGemType} from "@Content/Modules/Market/GemTypeValues";
    import MarketBids, {type KeptSack} from "@Content/Modules/Market/MarketBids";
    import {formatProfit, getGemsCost} from "@Content/Modules/Market/profit";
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

    let sack = $state.raw<KeptSack|null>(null);
    let now: number = $state(Date.now()); // for the age of what's saved
    let itemsOf: Record<GemItemKind, Map<number, GemItem & {loadedAt: number, staleAt: number}>> = $state.raw({items: new Map(), foils: new Map()});
    let saved: Record<string, number> = $state.raw({}); // gems by market hash
    let found: Record<string, number> = $state.raw({}); // without the ones that were asked for the user's own items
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
        if (kind === "items") {
            return saved;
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
    // A foil card gives far more than the backgrounds and emoticons of its game, and a normal card can give less
    const gameGems = $derived(kind === "items"
        ? Object.fromEntries(Object.entries(found).filter(([hash]) => !isFoilHash(hash)))
        : gems);

    const rows = $derived(getGemRows(packs, {items, gems, gameGems, sack}));
    const shown = $derived(rows.filter(({name, isCheaper}) =>
        name.toLowerCase().includes(search.trim().toLowerCase()) && (!cheaperOnly || isCheaper)
    ));
    const unpriced = $derived(rows.filter(({appid, status}) => status === "unpriced" && !items.has(appid)));
    const isStale = $derived(({staleAt}: GemRow) => staleAt !== null && staleAt <= now);
    // By now another item can be the cheapest one, so these get a newer price before their gems are asked for
    const unchecked = $derived(rows.filter(row => row.status === "unchecked" && !failed.has(row.hash!) && !isStale(row)));
    const stale = $derived(rows
        .filter(isStale)
        .map(row => ({row, overdue: (now - row.loadedAt!) / (row.staleAt! - row.loadedAt!)}))
        .sort((a, b) => b.overdue - a.overdue)
        .map(({row}) => row));
    const unknown = $derived(rows.filter(({status, hash}) => status === "unchecked" && failed.has(hash!)).length);

    // How many prices are needed depends on the price of gems, unless none of the games were checked yet
    const isSackOld = $derived(isOld(sack?.loadedAt, now));
    const isSackStale = $derived(isOld(sack?.loadedAt, now, StaleAges.busy));
    const needsSack = $derived(!sack || isSackStale);
    const sackRequest = $derived(needsSack || isSackOld ? 1 : 0); // prices are searched up to what the gems are worth
    const isSackFirst = $derived(needsSack && (unpriced.length === 0 || Object.keys(gameGems).length > 0));

    const step = $derived(isSackFirst ? "gem price" : needsSack || unpriced.length > 0 ? "prices" : unchecked.length > 0 ? "gem values" : stale.length > 0 ? "newer prices" : null);
    const requests = $derived(step === "gem price" ? 1 : step === "prices" || step === "newer prices"
        ? Math.ceil((step === "prices" ? unpriced : stale).length / GamesPerSearch) * SearchesPerBatch + sackRequest
        : unchecked.length + Math.ceil(unchecked.filter(({hash}) => !types[hash!]).length / TypesPerPage));

    const countOf = (amount: number, unit: string) => `${amount.toLocaleString("en-US")} ${unit}${amount === 1 ? "" : "s"}`;
    const what = $derived(step === "prices" ? `prices for ${countOf(unpriced.length, "game")}`
        : step === "newer prices" ? `newer prices for ${countOf(stale.length, "game")}`
        : step === "gem values" ? `gem values for ${countOf(unchecked.length, "item")}` : "gem price");
    const leftOut = $derived((step === "prices" || step === "newer prices") && sackRequest ? "One request is for the gem price." : "");

    async function loadSaved(): Promise<void> {
        const [savedItems, savedFoils, savedFoilGems, savedGems, savedFound, savedTypes, savedUnknown, savedSack] = await Promise.all([
            GemItems.getKept(),
            GemItems.getKept("foils"),
            GemTypeValues.getFoils(),
            GemItems.getGems(),
            GemItems.getFoundGems(),
            GemItems.getTypes(),
            GemItems.getUnknown(),
            MarketBids.getKeptSack()
        ]);
        itemsOf = {items: savedItems, foils: savedFoils};
        foilGems = savedFoilGems;
        saved = savedGems;
        found = savedFound;
        types = savedTypes;
        failed = savedUnknown;
        sack = savedSack?.currency === currency ? savedSack : null;
        now = Date.now();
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
        const isNewer = step === "newer prices";
        if (sackRequest) {
            await loadSack(signal, report);
        }

        // The games with the dearest items first, so that those of one search have about the same limit
        const packGems = new Map(packs.map(pack => [pack.appid, pack.gems]));
        const missing = (isNewer ? stale : unpriced)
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
            itemsOf = {...itemsOf, [kind]: await GemItems.getKept(kind)};
            now = Date.now();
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
                [saved, found, foilGems, types, failed] = await Promise.all([GemItems.getGems(), GemItems.getFoundGems(), GemTypeValues.getFoils(), GemItems.getTypes(), GemItems.getUnknown()]);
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
        await (step === "gem price" ? loadSack : step === "gem values" ? loadGems : loadPrices)(signal, report);
    }

    async function onloaded(): Promise<void> {
        await loadSaved().catch(e => console.error(e));
        window.dispatchEvent(new Event(PacksChanged)); // the price of gems could be new
    }

    /** It looks less certain than what's worked out from newer prices */
    function isUncertain(row: GemRow): boolean {
        return isSackStale || isStale(row);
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


{#snippet age(what: string, loadedAt: number|null)}
    {#if loadedAt !== null && isOld(loadedAt, now)}
        <div class="note age">{what} loaded {formatAge(loadedAt, now)}</div>
    {/if}
{/snippet}

<div class="bar" role="radiogroup" aria-label="Items to turn into gems">
    <label><input type="radio" name="as-gem-kind" value="items" bind:group={kind} disabled={isLoading}> Backgrounds and emoticons</label>
    <label><input type="radio" name="as-gem-kind" value="foils" bind:group={kind} disabled={isLoading}> Foil cards</label>
</div>

<p class="intro">
    What 1,000 gems cost from each game's cheapest {kind === "foils" ? "foil card" : "item"}.
    {sack && sack.lowestListing > 0 ? `A sack costs ${format(sack.lowestListing)}.` : ""}
</p>
<details>
    <summary>Which items are checked</summary>
    <p>
        {#if kind === "foils"}
            Foil cards that cost up to a third of the gems in their booster pack, and the ones with a saved gem value.
        {:else}
            Backgrounds and emoticons {sack && sack.lowestListing > 0 ? `up to ${format(getMaxPrice(UsualMaxGems, sack))},` : "that cost up to"} the price of {UsualMaxGems} gems.
        {/if}
    </p>
</details>

<LoadBar {step} {what} {requests} {leftOut} delay={RequestDelay} {load} {onloaded}
         note={unknown > 0 ? `No gem value for ${countOf(unknown, "item")}. Try again in half an hour.` : ""} bind:isLoading />

{#if sack && isSackOld}
    <p class="note sack-age">Gem price loaded {formatAge(sack.loadedAt, now)}.</p>
{/if}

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
                                    {#if row.status === "none"}
                                        {@render age("Prices", row.loadedAt)}
                                    {/if}
                                {/if}
                            </div>
                        </div>
                    </td>
                    {#if row.hash}
                        <td class="number" data-label="For sale">{row.forSale?.toLocaleString("en-US") ?? ""}</td>
                        <td class="number" data-label="Price">
                            {format(row.price)}
                            {@render age("Price", row.loadedAt)}
                        </td>
                        <td class="number" data-label="Gems">
                            {#if row.status !== "unchecked"}
                                {row.gems}
                            {:else}
                                <span class="note">{failed.has(row.hash) ? "Not known" : "Not loaded"}</span>
                            {/if}
                        </td>
                        <td class="number" data-label="Per 1,000 gems">{row.perSack === null ? "" : format(row.perSack)}</td>
                        <td class="number" data-label="Saved per 1,000" class:profit={row.isCheaper && !isUncertain(row)} class:stale={isUncertain(row)}>
                            {row.saved === null ? "" : formatProfit(row.saved, currency)}
                            {#if kind === "foils" && row.isCheaper && sack}
                                <div class="note">{formatProfit(getGemsCost(row.gems!, sack.lowestListing) - row.price, currency)} for this card</div>
                            {/if}
                        </td>
                        <td class="number" data-label="Profit if sold as a sack" class:profit={(row.sackProfit ?? 0) > 0 && !isUncertain(row)} class:stale={isUncertain(row)}>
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
                            No games match. Clear the search{cheaperOnly ? " or untick Cheaper than a sack only" : ""}.
                        {:else if step}
                            Nothing found yet. Load {step} next.
                        {:else if unknown > 0}
                            Nothing found yet. Some gem values are missing.
                        {:else}
                            No item is cheaper than a sack now.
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


<style>
    p {
        margin: 4px 0 12px;
    }

    details {
        margin-bottom: 12px;
        color: #acb2b8;
    }

    summary {
        width: fit-content;
        cursor: pointer;
    }

    details p {
        max-width: 640px;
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

    .note, .stale {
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
