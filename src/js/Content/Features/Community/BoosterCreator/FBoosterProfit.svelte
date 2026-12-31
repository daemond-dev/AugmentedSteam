<script lang="ts">
    import {restoreChoices, saveChoices} from "@Content/Features/Community/BoosterCreator/choices";
    import GemItemList from "@Content/Features/Community/BoosterCreator/GemItemList.svelte";
    import LoadBar from "@Content/Features/Community/BoosterCreator/LoadBar.svelte";
    import CardValues, {type PricedCard} from "@Content/Modules/Market/CardValues";
    import {getAccountLabel} from "@Content/Modules/Market/CraftablePacks";
    import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
    import Price from "@Content/Modules/Currency/Price";
    import {SackHash} from "@Content/Modules/Market/GemCosts";
    import GameMarkets from "@Content/Modules/Market/GameMarkets";
    import ItemPrices, {PacksPerSearch, type PackPrice} from "@Content/Modules/Market/ItemPrices";
    import MarketBids, {ItemNotFoundError, type TMarketBid} from "@Content/Modules/Market/MarketBids";
    import {formatPerCard} from "@Content/Modules/Market/packPrice";
    import {formatProfit} from "@Content/Modules/Market/profit";
    import MarketStatus from "@Content/Modules/Market/MarketStatus";
    import {RateLimitError} from "@Content/Modules/Market/SteamQueue";
    import SoldCounts, {MinSales, type RecentSales} from "@Content/Modules/Market/SoldCounts";
    import getPackRows, {getListNote, getMarketUrl, getPackHash, getSetSize, needsSales, PacksChanged, sortRows, type Pack, type PackRow, type SortColumn} from "@Content/Features/Community/BoosterCreator/packList";
    import {onMount} from "svelte";

    const CommunityAppid = 753;
    const PageSize = 100;
    const RequestDelay = 2000; // there can be many, Steam blocks more than about 50 a minute
    const SalesDelay = 3500; // Steam is said to allow fewer of these, about 20 a minute
    const MaxFailures = 3; // in a row, when loading sales
    const MaxMisses = 5; // in a row, by then something else could be wrong

    type View = "craft"|"flip"|"open"|"gems";

    interface Column {
        key: SortColumn,
        label: string,
        title?: string
    }

    const Views: Array<{key: View, label: string}> = [
        {key: "craft", label: "Craft and sell packs"},
        {key: "flip", label: "Buy packs and sell them again"},
        {key: "open", label: "Open packs and sell the cards"},
        {key: "gems", label: "Buy items to turn into gems"}
    ];

    const CraftColumns: Column[] = [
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

    const FlipColumns: Column[] = [
        {key: "name", label: "Game"},
        {key: "forSale", label: "For sale"},
        {key: "wanted", label: "Wanted", title: "How many copies people want to buy, at any price"},
        {key: "sold", label: "Sold in 24 hours"},
        {key: "bid", label: "Highest bid"},
        {key: "listPrice", label: "Usual price", title: "What people recently paid, or the lowest listing if that's lower"},
        {key: "listReceived", label: "You receive"},
        {key: "flipProfit", label: "Profit"}
    ];

    const OpenColumns: Column[] = [
        {key: "name", label: "Game"},
        {key: "openCost", label: "Pack cost", title: "The cheaper one of crafting it and buying it"},
        {key: "openReceived", label: "3 average cards", title: "What you receive for them after fees"},
        {key: "openProfit", label: "Profit"}
    ];

    const DefaultSort: Record<Exclude<View, "gems">, SortColumn> = {craft: "profit", flip: "flipProfit", open: "openProfit"};

    const ChoicesKey = "as_booster_profit";

    interface Account {
        steamId: string,
        name: string
    }

    /** The phone app can change the account by itself, the browser can't */
    interface AppAccounts {
        steamIds: string[],
        switchTo: (steamId: string, appid: number) => void
    }

    interface Props {
        packs: Pack[],
        accounts: Account[] // the one that's signed in comes first, empty when there are no others
    }

    let { packs: allPacks, accounts }: Props = $props();

    const appAccounts = (window as Window & {appAccounts?: AppAccounts}).appAccounts;

    const currency = CurrencyManager.storeCurrency;

    let prices: Map<number, PackPrice> = $state.raw(new Map());
    let bids: Record<string, TMarketBid> = $state.raw({});
    let sold: Record<string, number> = $state.raw({});
    let recent: Record<string, RecentSales> = $state.raw({});
    let cards: Map<number, PricedCard[]> = $state.raw(new Map());
    let notFound: ReadonlySet<string> = $state.raw(new Set());
    let isOpen: Record<string, boolean> = $state.raw({});
    let games: Map<number, boolean> = $state.raw(new Map());
    let sack: TMarketBid|null = $state.raw(null);
    let unreadable: ReadonlySet<string> = $state.raw(new Set()); // market hashes whose sales failed to load, tried again after a reload

    const choices = restoreChoices(ChoicesKey, {
        view: "craft" as View,
        search: "",
        profitableOnly: false,
        sortColumn: "profit" as SortColumn,
        isDescending: true,
        limit: PageSize,
        account: ""
    });
    const isKnown = (id: string) => accounts.some(({steamId}) => steamId === id);
    let view: View = $state(choices.view);
    let wasGemsOpened: boolean = $state(choices.view === "gems"); // loading goes on when another one is picked
    let search: string = $state(choices.search);
    let profitableOnly: boolean = $state(choices.profitableOnly);
    let sortColumn: SortColumn = $state(choices.sortColumn);
    let isDescending: boolean = $state(choices.isDescending);
    let limit: number = $state(choices.limit);
    let account: string = $state(isKnown(choices.account) ? choices.account : ""); // all of them when it's empty
    $effect(() => saveChoices(ChoicesKey, {view, search, profitableOnly, sortColumn, isDescending, limit, account}));
    let notMine: number|null = $state(null); // the game that was picked, but only another account can craft now

    const packs = $derived(!account ? allPacks : allPacks.filter(({isMine, others}) =>
        account === accounts[0]!.steamId ? isMine : others.some(({steamId}) => steamId === account)));
    let isLoading: boolean = $state(false);

    const columns = $derived.by(() => view === "flip" ? FlipColumns : view === "open" ? OpenColumns : CraftColumns);

    const rows = $derived(getPackRows(packs, {prices, bids, sold, recent, cards, notFound, isOpen, games, sack}));
    // Only for the list, bids are loaded in the order of the rows
    const shown = $derived(sortRows(rows.filter(row =>
        row.name.toLowerCase().includes(search.trim().toLowerCase()) && (!profitableOnly || isProfitable(row))
    ), sortColumn, isDescending));

    const unpriced = $derived(rows.filter(({appid, status}) => status !== "closed" && !prices.has(appid)));
    const unchecked = $derived(rows.filter(({status}) => status === "unchecked"));
    const withoutSales = $derived(rows.filter(row => needsSales(row, view === "flip") && !unreadable.has(row.hash)));
    const cardBatches = $derived(CardValues.getBatches(rows
        .filter(row => !row.hasCards && row.status !== "closed")
        .map(row => ({appid: row.appid, setSize: getSetSize(row)}))));

    const cardsToCheck = $derived(sortRows(rows, "openProfit", true).flatMap(row => row.cardsToCheck).filter(hash => !unreadable.has(hash)));

    const step = $derived.by(() => unpriced.length > 0 || !sack ? "prices"
        : view === "open" ? (cardBatches.length > 0 ? "cards" : cardsToCheck.length > 0 ? "card sales" : null)
        : unchecked.length > 0 ? "bids" : withoutSales.length > 0 ? "sales" : null);
    const requests = $derived(step === "prices"
        ? Math.ceil(unpriced.length / PacksPerSearch) + (sack ? 0 : 1)
        : step === "cards" ? cardBatches.length : step === "card sales" ? cardsToCheck.length : step === "bids" ? unchecked.length : withoutSales.length);

    function isProfitable({profit, listProfit, flipProfit, openProfit}: PackRow): boolean {
        return (view === "flip" ? [flipProfit] : view === "open" ? [openProfit] : [profit, listProfit]).some(amount => (amount ?? 0) > 0);
    }

    function pickView(key: View): void {
        view = key;
        if (key === "gems") {
            wasGemsOpened = true;
            return;
        }
        sortColumn = DefaultSort[key];
        isDescending = true;
        limit = PageSize;
    }

    async function loadSaved(): Promise<void> {
        const [savedPrices, savedBids, savedSold, savedRecent, savedCards, savedMissing, savedStatus, savedGames] = await Promise.all([
            ItemPrices.getSavedPacks(),
            MarketBids.getAllSaved(CommunityAppid),
            SoldCounts.getAllSaved(CommunityAppid),
            SoldCounts.getAllRecent(CommunityAppid),
            CardValues.getSaved(),
            MarketBids.getAllMissing(CommunityAppid),
            MarketStatus.getAllSaved(CommunityAppid),
            GameMarkets.getSaved()
        ]);
        prices = savedPrices;
        bids = savedBids;
        sold = savedSold;
        recent = savedRecent;
        cards = savedCards;
        notFound = savedMissing;
        isOpen = savedStatus;
        games = savedGames;
        const savedSack = savedBids[SackHash];
        sack = savedSack?.currency === currency ? savedSack : null;
    }

    async function loadPrices(signal: AbortSignal, report: (text: string) => void): Promise<void> {
        const missing = unpriced;
        const total = requests;
        let request = 0;

        // First, the prices are no use without it
        if (!sack) {
            report(`Loading prices, request ${++request} of ${total}`);
            const loaded = await MarketBids.getSavedOrFetch(CommunityAppid, SackHash, undefined, {currency, delay: RequestDelay, signal});
            if (loaded.currency !== currency) {
                throw new Error(`The gem price isn't in ${currency}`);
            }
            await loadSaved();
        }

        for (let i = 0; i < missing.length; i += PacksPerSearch) {
            signal.throwIfAborted();
            report(`Loading prices, request ${++request} of ${total}`);
            const batch = missing
                .slice(i, i + PacksPerSearch)
                .map(pack => ({appid: pack.appid, hash: getPackHash(pack)}));
            await ItemPrices.loadPacks(batch, RequestDelay, signal);
            await loadSaved();
        }
    }

    /** The ones that could make the most come first */
    async function loadBids(signal: AbortSignal, report: (text: string) => void): Promise<void> {
        const missing = unchecked;
        let total = missing.length;
        let request = 0;
        let misses = 0;
        for (const {hash, needsStatus} of missing) {
            signal.throwIfAborted();
            report(`Loading bids, request ${++request} of ${total}`);
            let bid: TMarketBid;
            try {
                if (needsStatus) {
                    const canBeSold = await MarketStatus.getSavedOrFetch(CommunityAppid, hash, {delay: RequestDelay, signal});
                    isOpen = {...isOpen, [hash]: canBeSold};
                    if (!canBeSold) {
                        misses = 0;
                        continue;
                    }
                    report(`Loading bids, request ${++request} of ${++total}`);
                }
                bid = await MarketBids.getSavedOrFetch(CommunityAppid, hash, undefined, {
                    currency, rememberMissing: true, delay: RequestDelay, signal
                });
                if (bid.lowestListing <= 0 && !isOpen[hash]) {
                    report(`Loading bids, request ${++request} of ${++total}`);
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

    /** An item that fails is left out, or it would stop the others every time. Several in a row mean that something else is wrong. */
    async function loadHistories(hashes: string[], label: string, signal: AbortSignal, report: (text: string) => void): Promise<void> {
        let failed: string[] = [];
        for (const [i, hash] of hashes.entries()) {
            signal.throwIfAborted();
            report(`Loading ${label}, request ${i + 1} of ${hashes.length}`);
            try {
                await SoldCounts.loadRecent(CommunityAppid, hash, {delay: SalesDelay, signal});
            } catch (e) {
                if (signal.aborted || e instanceof RateLimitError || failed.length + 1 === MaxFailures) {
                    throw e;
                }
                if (hashes.length === 1) {
                    unreadable = new Set([...unreadable, hash]); // or every click would ask for it again
                    throw e;
                }
                console.error(e);
                failed.push(hash);
                continue;
            }
            unreadable = new Set([...unreadable, ...failed]);
            failed = [];
            [sold, recent] = await Promise.all([SoldCounts.getAllSaved(CommunityAppid), SoldCounts.getAllRecent(CommunityAppid)]);
        }
        if (failed.length > 0) {
            unreadable = new Set([...unreadable, ...failed]);
            throw new Error("Failed to load the last sales");
        }
    }

    /** Only for packs that could make a profit, it's another request for each */
    async function loadSales(signal: AbortSignal, report: (text: string) => void): Promise<void> {
        await loadHistories(withoutSales.map(({hash}) => hash), "sales", signal, report);
    }

    /** As many games share a request as their cards fit in one */
    async function loadCards(signal: AbortSignal, report: (text: string) => void): Promise<void> {
        const batches = cardBatches;
        for (const [i, batch] of batches.entries()) {
            signal.throwIfAborted();
            report(`Loading cards, request ${i + 1} of ${batches.length}`);
            await CardValues.load(batch, {delay: RequestDelay, signal});
            cards = await CardValues.getSaved();
        }
    }

    /** Only for cards with a high price, their listing says little when nobody buys them */
    async function loadCardSales(signal: AbortSignal, report: (text: string) => void): Promise<void> {
        await loadHistories(cardsToCheck, "card sales", signal, report);
    }

    async function load(signal: AbortSignal, report: (text: string) => void): Promise<void> {
        await (step === "prices" ? loadPrices : step === "bids" ? loadBids : step === "cards" ? loadCards : step === "card sales" ? loadCardSales : loadSales)(signal, report);
    }

    async function onloaded(): Promise<void> {
        await loadSaved().catch(e => console.error(e));
        window.dispatchEvent(new Event(PacksChanged));
    }

    /** Numbers start with the highest, names with A */
    function sortBy(column: SortColumn): void {
        isDescending = column === sortColumn ? !isDescending : column !== "name";
        sortColumn = column;
    }

    function formatAmount(amount: number): string {
        return new Price(amount / 100, currency).toString();
    }

    function getFlipNote(row: PackRow): string {
        switch (row.status) {
            case "closed": return "Can't be sold";
            case "not-found": return "Not found";
            case "no-profit": return "Bids not checked";
            case "unchecked": return "Bids not loaded";
            case "unknown": return "";
        }
        return row.bid === null ? "No bids" : getListNote(row, true);
    }

    /** Steam's form listens to its own list */
    function pick({appid, isMine, availableAt, others}: PackRow): void {
        const isForOthers = !isMine || (availableAt !== null && others.some(other => other.availableAt === null));
        notMine = isForOthers ? appid : null;
        if (!isMine) {
            return;
        }
        const select = document.querySelector<HTMLSelectElement>("#booster_game_selector");
        if (!select) {
            return;
        }
        select.value = String(appid);
        select.dispatchEvent(new Event("change", {bubbles: true}));
        select.scrollIntoView({block: "center"});
        select.focus({preventScroll: true});
    }

    function getCrafters({isMine, others}: PackRow): string {
        const names = [...isMine ? [accounts[0]!] : [], ...others].map(getAccountLabel);
        return names.length < 2 ? names.join() : `${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}`;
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
        {formatAmount(amount)}
        <div class="note">{formatPerCard(amount / 100, currency)}</div>
    {/if}
{/snippet}

{#snippet sales(row: PackRow)}
    {#if row.sold !== null}
        {row.sold.toLocaleString("en-US")}
        {#if row.soldRecently !== null}
            {#if row.soldRecently > 0 || row.soldLong === null}
                <div class="note">{row.soldRecently.toLocaleString("en-US")} in 30 days</div>
            {:else}
                <div class="note">{row.soldLong.toLocaleString("en-US")} in 90 days</div>
            {/if}
        {/if}
    {/if}
{/snippet}

<section aria-labelledby="as-pack-profit">
    <h3 id="as-pack-profit">Profit by booster pack</h3>
    <fieldset>
        <legend>What to compare</legend>
        {#each Views as {key, label} (key)}
            <label><input type="radio" name="as-profit-view" value={key} checked={view === key} onchange={() => pickView(key)}> {label}</label>
        {/each}
    </fieldset>

    {#if accounts.length > 0}
        <label class="account">
            Account
            <select bind:value={account} onchange={() => limit = PageSize}>
                <option value="">All {accounts.length} accounts</option>
                {#each accounts as {steamId, name}, i (steamId)}
                    <option value={steamId}>{getAccountLabel({steamId, name})}{i === 0 ? " (signed in)" : ""}</option>
                {/each}
            </select>
        </label>
    {/if}

    {#if wasGemsOpened}
        <div hidden={view !== "gems"}>
            <GemItemList packs={packs.filter(({appid}) => games.get(appid) !== false)} />
        </div>
    {/if}

    <div hidden={view === "gems"}>
    <p>
        {#if view === "flip"}
            The profit is from buying a pack at the highest bid and selling it at its usual price, after fees.
            The usual price is what people recently paid, or the lowest listing if that's lower.
            It stays empty with fewer than {MinSales} sales in 90 days.
            Your order waits until somebody sells to you.
            Steam doesn't let you sell a pack from the market again for 7 days.
            Bids are only loaded for packs that could also make a profit when crafted.
        {:else if view === "open"}
            The profit is from selling three average cards of the game at their lowest listings, after fees.
            A card listed far above the rest of its set counts at the set's middle price until its sales are loaded.
            Then it counts at what people usually paid in the last 90 days.
            You can get cards that are worth less. Foil cards aren't counted.
            The pack cost is the lower of its gems and its lowest listing.
        {:else}
            Both profits are after fees and the price of the gems. "Profit now" is from selling to the highest bid.
            "Profit if listed" is from putting the pack up for sale, once somebody buys it.
            It uses what people recently paid, or the lowest listing if that's lower.
            A pack with fewer than {MinSales} sales in 90 days gets no price, whatever it's listed for.
        {/if}
        Prices are saved for an hour.
    </p>

    <LoadBar {step} {requests} delay={step === "sales" || step === "card sales" ? SalesDelay : RequestDelay} {load} {onloaded} bind:isLoading
             note={view !== "open" && step === "prices" && unchecked.length > 0 ? "Bids can be loaded once all prices are." : ""} />

    <div class="bar">
        <input type="search" placeholder="Search by game" aria-label="Search by game" bind:value={search}>
        <label><input type="checkbox" bind:checked={profitableOnly}> Profitable only</label>
        <!-- In place of the column names on a phone -->
        <div class="sort-by">
            <select aria-label="Sort by" value={sortColumn} onchange={e => sortBy(e.currentTarget.value as SortColumn)}>
                {#each columns as {key, label} (key)}
                    <option value={key}>Sort by {label.toLowerCase()}</option>
                {/each}
            </select>
            <button type="button" class="btn_grey_grey btn_medium" onclick={() => sortBy(sortColumn)}>
                <span>{sortColumn === "name" ? (isDescending ? "Z to A" : "A to Z") : isDescending ? "Highest first" : "Lowest first"}</span>
            </button>
        </div>
    </div>

    <div class="scroll">
        <table class={view}>
            <thead>
                <tr>
                    {#each columns as {key, label, title} (key)}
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
                                    <button type="button" class="game" title={row.isMine ? "Select this game in the form above" : undefined} onclick={() => pick(row)}>{row.name}</button>
                                    {#if row.availableAt !== null}
                                        <span class="note">Crafted already{accounts.length > 0 ? ` on ${getAccountLabel(accounts[0]!)}` : ""}.{row.availableAt ? ` Available again ${row.availableAt}.` : ""}</span>
                                    {/if}
                                    {#if accounts.length > 0}
                                        <div class="note">Craft with {getCrafters(row)}</div>
                                        {#each row.others.filter(({availableAt}) => availableAt !== null) as other (other.steamId)}
                                            <div class="note">Crafted already on {getAccountLabel(other)}.{other.availableAt ? ` Available again ${other.availableAt}.` : ""}</div>
                                        {/each}
                                    {/if}
                                    {#if notMine === row.appid}
                                        <div class="not-mine" role="status">
                                            {row.isMine
                                                ? "The account you're signed in to crafted this pack already."
                                                : "The account you're signed in to can't craft this pack."}
                                            {#each row.others.filter(other => !row.isMine || other.availableAt === null) as other (other.steamId)}
                                                {#if appAccounts?.steamIds.includes(other.steamId)}
                                                    <div>
                                                        <button type="button" class="btn_grey_grey btn_medium" onclick={() => appAccounts.switchTo(other.steamId, row.appid)}>
                                                            <span>Switch to {getAccountLabel(other)}</span>
                                                        </button>
                                                    </div>
                                                {:else}
                                                    <div>Sign in to {getAccountLabel(other)} to craft it.</div>
                                                {/if}
                                            {/each}
                                        </div>
                                    {/if}
                                </div>
                            </div>
                        </td>
                        {#if view === "flip"}
                            <td class="number" data-label="For sale">{row.forSale?.toLocaleString("en-US") ?? ""}</td>
                            <td class="number" data-label="Wanted">{row.wanted?.toLocaleString("en-US") ?? ""}</td>
                            <td class="number" data-label="Sold in 24 hours">{@render sales(row)}</td>
                            <td class="number" data-label="Highest bid">{@render packPrice(row.bid)}</td>
                            <td class="number" data-label="Usual price">{@render packPrice(row.listPrice)}</td>
                            <td class="number" data-label="You receive">{@render packPrice(row.listReceived)}</td>
                            <td class="number" data-label="Profit" class:profit={(row.flipProfit ?? 0) > 0}>
                                {#if row.flipProfit !== null}
                                    {formatProfit(row.flipProfit, currency)}
                                {:else}
                                    <span class="note">{getFlipNote(row)}</span>
                                {/if}
                            </td>
                        {:else if view === "open"}
                            <td class="number" data-label="Pack cost">
                                {@render packPrice(row.openCost)}
                                {#if row.openCost !== null}
                                    <div class="note">{row.isBought ? "to buy" : "to craft"}</div>
                                {/if}
                            </td>
                            <td class="number" data-label="3 average cards">
                                {@render packPrice(row.openReceived)}
                                {#if row.cards}
                                    <div class="note">Listed from {formatAmount(row.cards.low)} to {formatAmount(row.cards.high)}</div>
                                    {#if row.cards.listed < getSetSize(row)}
                                        <div class="note">{row.cards.listed} of {getSetSize(row)} cards for sale</div>
                                    {/if}
                                    {#if row.cards.unchecked.length > 0}
                                        <div class="note">{row.cards.unchecked.length} {row.cards.unchecked.length === 1 ? "price" : "prices"} not checked</div>
                                    {/if}
                                    {#if row.cards.lowered > 0}
                                        <div class="note">{row.cards.lowered} overpriced, counted for less</div>
                                    {/if}
                                {/if}
                            </td>
                            <td class="number" data-label="Profit" class:profit={(row.openProfit ?? 0) > 0}>
                                {#if row.openProfit !== null}
                                    {formatProfit(row.openProfit, currency)}
                                {:else if row.status === "closed"}
                                    <span class="note">Can't be sold</span>
                                {:else if row.cost === null}
                                    <span class="note">Gem price not loaded</span>
                                {:else if row.hasCards}
                                    <span class="note">No cards for sale</span>
                                {:else}
                                    <span class="note">Cards not loaded</span>
                                {/if}
                            </td>
                        {:else}
                            <td class="number" data-label="Gems">{row.gems.toLocaleString("en-US")}</td>
                            <td class="number" data-label="Cost">{@render packPrice(row.cost)}</td>
                            <td class="number" data-label="For sale">{row.forSale?.toLocaleString("en-US") ?? ""}</td>
                            <td class="number" data-label="Wanted">{row.wanted?.toLocaleString("en-US") ?? ""}</td>
                            <td class="number" data-label="Sold in 24 hours">{@render sales(row)}</td>
                            <td class="number" data-label="You receive">{@render packPrice(row.received)}</td>
                            <td class="number" data-label="Profit now" class:profit={(row.profit ?? 0) > 0}>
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
                            <td class="number" data-label="Profit if listed" class:profit={(row.listProfit ?? 0) > 0}>
                                {#if row.listProfit !== null && row.listPrice !== null}
                                    {formatProfit(row.listProfit, currency)}
                                    <div class="note">at {new Price(row.listPrice / 100, currency).toString()}</div>
                                    <div class="note">{formatPerCard(row.listPrice / 100, currency)}</div>
                                {:else if getListNote(row, false)}
                                    <span class="note">{getListNote(row, false)}</span>
                                {/if}
                            </td>
                        {/if}
                    </tr>
                {:else}
                    <tr>
                        <td colspan={columns.length}>
                            {#if packs.length === 0}
                                {getAccountLabel(accounts.find(({steamId}) => steamId === account) ?? accounts[0]!)} has no booster packs to craft. Pick another account to see more.
                            {:else if search.trim()}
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
    </div>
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

    fieldset {
        display: flex;
        flex-wrap: wrap;
        gap: 6px 16px;
        margin: 8px 0 12px;
        padding: 0;
        border: 0;
    }

    legend {
        margin-bottom: 6px;
        padding: 0;
        color: #acb2b8;
    }

    fieldset label {
        display: flex;
        align-items: center;
        gap: 6px;
        cursor: pointer;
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

    .account {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
        margin-bottom: 12px;
        color: #acb2b8;
    }

    .account select {
        max-width: 100%;
        padding: 6px 8px;
        border: 1px solid #000000;
        border-radius: 3px;
        background: #1b1d22;
        color: #dfe3e6;
        font: inherit;
    }

    .not-mine {
        margin: 4px 0;
        color: #ffffff;
    }

    .not-mine button {
        margin-top: 6px;
    }

    .sort-by {
        display: none;
        gap: 8px;
    }

    .sort-by select {
        flex: 1;
        min-width: 0;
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
