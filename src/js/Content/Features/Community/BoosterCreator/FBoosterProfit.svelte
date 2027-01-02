<script lang="ts">
    import {restoreChoices, saveChoices} from "@Content/Features/Community/BoosterCreator/choices";
    import GemItemList from "@Content/Features/Community/BoosterCreator/GemItemList.svelte";
    import LoadBar, {type Update} from "@Content/Features/Community/BoosterCreator/LoadBar.svelte";
    import CardValues, {type CardGame, type PricedCard} from "@Content/Modules/Market/CardValues";
    import CraftPlan from "@Content/Features/Community/BoosterCreator/CraftPlan.svelte";
    import {isSoldWeekly} from "@Content/Features/Community/BoosterCreator/craftPlan";
    import {getAccountLabel, type CraftAccount, type GemBalance} from "@Content/Modules/Market/CraftablePacks";
    import {getPackChecks, getSavedPackData} from "@Content/Features/Community/BoosterCreator/packResults";
    import type {LoadTask} from "@Content/Modules/LoadJobs/types";
    import type {OwnListing, OwnOrder} from "@Content/Modules/Market/OwnAccounts";
    import {formatReadyTime} from "@Content/Modules/Market/readyTime";
    import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
    import Price from "@Content/Modules/Currency/Price";
    import {SackHash} from "@Content/Modules/Market/GemCosts";
    import GameMarkets from "@Content/Modules/Market/GameMarkets";
    import ItemPrices, {PacksPerSearch, type PackPrice} from "@Content/Modules/Market/ItemPrices";
    import MarketBids, {ItemNotFoundError, type KeptBid, type KeptSack, type TMarketBid} from "@Content/Modules/Market/MarketBids";
    import {formatAge, FreshAge, getDaysSince, getLongGap, isOld, ListAge, StaleAges} from "@Content/Modules/Market/age";
    import PackResults, {isCraftProfit, isFlipProfit, MaxChecks, type PackChecks} from "@Content/Modules/Market/PackResults";
    import {formatPackPrice, formatPerCard} from "@Content/Modules/Market/packPrice";
    import {formatProfit, getSackPrice, type GemBasis} from "@Content/Modules/Market/profit";
    import {BidHashes, getBidPrice, getTopCopies, type BidChoice} from "@Content/Modules/Market/bidPrice";
    import {getSalesRates, type GetSalesRate} from "@Content/Modules/Market/marketSpeed";
    import getSmartBid, {formatSmartBid} from "@Content/Modules/Market/smartBid";
    import BuyOrders, {type TBuyOrder} from "@Content/Modules/Market/BuyOrders";
    import {getLoadError} from "@Content/Modules/Market/loadError";
    import {FewListings, getOneCardNote} from "@Content/Features/Community/BoosterCreator/cardAverage";
    import MarketStatus from "@Content/Modules/Market/MarketStatus";
    import {RateLimitError} from "@Content/Modules/Market/SteamQueue";
    import SoldCounts, {MinSales, type RecentSales} from "@Content/Modules/Market/SoldCounts";
    import getPackRows, {getBadgeUrl, getBidProfit, getBidReceived, getFlip, getListNote, getMarketUrl, getOverdue, getPackHash, getSetSize, getStaleListings, getStaleRows, mergePacks, needsSales, PacksChanged, sortRows, type Pack, type PackData, type PackRow, type PackView, type SortColumn} from "@Content/Features/Community/BoosterCreator/packList";
    import {holdPage} from "@Content/Modules/Context/pageHold";
    import {onMount} from "svelte";

    const CommunityAppid = 753;
    const PageSize = 100;
    const RequestDelay = 2000; // there can be many, Steam blocks more than about 50 a minute
    const SalesDelay = 3500; // Steam is said to allow fewer of these, about 20 a minute
    const TrendStep = 15; // percent, a smaller difference between 30 and 90 days isn't worth a line
    const OrderAge = 5 * 60 * 1000; // an order needs a newer bid than this, like MarketBids.getForOrder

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

    // A sack bought by buy order isn't there yet, and gems the user has cost nothing now. Only the lowest listing gives a profit "now".
    const GemLabels: Record<GemBasis, {cost: string, costTitle?: string, profit: string, profitTitle: string, craft: string}> = {
        listing: {cost: "Cost", profit: "Profit now", profitTitle: "Sold to the highest bid", craft: "to craft"},
        bid: {
            cost: "Cost by sack bid", costTitle: "The gems at a buy order for a sack, one step above the highest bid",
            profit: "Profit after a sack bid", profitTitle: "Sold to the highest bid, once a buy order for a sack was filled",
            craft: "to craft, by sack bid"
        },
        held: {
            cost: "Sale value of the gems", costTitle: "What the gems would bring if you sold them as a sack, after fees",
            profit: "Profit over the gems", profitTitle: "Sold to the highest bid, compared with selling the gems as a sack",
            craft: "to craft, at their sale value"
        }
    };

    function getCraftColumns(basis: GemBasis): Column[] {
        const {cost, costTitle, profit, profitTitle} = GemLabels[basis];
        return [
            {key: "name", label: "Game"},
            {key: "gems", label: "Gems"},
            {key: "cost", label: cost, title: costTitle},
            {key: "forSale", label: "For sale"},
            {key: "wanted", label: "Wanted", title: "How many copies people want to buy, at any price"},
            {key: "sold", label: "Sold in 24 hours"},
            {key: "received", label: "You receive"},
            {key: "profit", label: profit, title: profitTitle},
            {key: "listProfit", label: "Profit if listed", title: "Put up for sale, once somebody buys it"}
        ];
    }

    const GemChoices: Array<{key: GemBasis, label: string}> = [
        {key: "listing", label: "Buy a sack now"},
        {key: "bid", label: "Bid on a sack"},
        {key: "held", label: "Gems you have"}
    ];

    const FlipColumns: Column[] = [
        {key: "name", label: "Game"},
        {key: "forSale", label: "For sale"},
        {key: "wanted", label: "Wanted", title: "How many copies people want to buy, at any price"},
        {key: "sold", label: "Sold in 24 hours"},
        {key: "bid", label: "Highest bid"},
        {key: "usualPrice", label: "Usual price", title: "What people recently paid"},
        {key: "listReceived", label: "You receive"},
        {key: "flipProfit", label: "Profit"}
    ];

    const OpenColumns: Column[] = [
        {key: "name", label: "Game"},
        {key: "openCost", label: "Pack cost", title: "The cheaper one of crafting it and buying it"},
        {key: "openReceived", label: "3 average cards", title: "What you receive for them after fees"},
        {key: "openBidLimit", label: "Bid up to", title: "The most a buy order for the pack can pay and still leave something after the three cards are sold"},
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
        own: Pack[], // what the account that's signed in can craft
        others: CraftAccount[], // as they were saved at their last visit
        accounts: Account[], // the one that's signed in comes first, empty when there are no others
        steamId: string|null, // of the account that's signed in
        readPage: () => Promise<{packs: Pack[], gems: GemBalance|null}> // both change when a pack is made
    }

    let { own, others, accounts, steamId, readPage }: Props = $props();

    const appAccounts = (window as Window & {appAccounts?: AppAccounts}).appAccounts;

    const currency = CurrencyManager.storeCurrency;

    let prices: Map<number, PackPrice> = $state.raw(new Map());
    let bids: PackData["bids"] = $state.raw({});
    let sold: Record<string, number> = $state.raw({});
    let recent: Record<string, RecentSales> = $state.raw({});
    let cards: Map<number, PricedCard[]> = $state.raw(new Map());
    let notFound: ReadonlySet<string> = $state.raw(new Set());
    let isOpen: Record<string, boolean> = $state.raw({});
    let games: ReadonlyMap<number, boolean> = $state.raw(new Map());
    let sack = $state.raw<KeptSack|null>(null);
    let cardTimes: NonNullable<PackData["cardTimes"]> = $state.raw(new Map());
    let results: PackChecks = $state.raw({}); // what earlier checks came to
    let now: number = $state(Date.now()); // for the age of what's saved
    let unreadable: ReadonlySet<string> = $state.raw(new Set()); // market hashes whose sales failed to load, tried again after a reload
    let held = $state.raw<GemBalance|null>(null);
    // svelte-ignore state_referenced_locally
    let ownPacks: Pack[] = $state.raw(own);
    const allPacks = $derived(mergePacks(ownPacks, others, now)); // a pack of the other account can be ready by now
    let allOwnOrders: ReadonlyMap<string, OwnOrder[]> = $state.raw(new Map()); // of all accounts, however old. Only to tell them from the bids of others.
    const ownOrders = $derived(new Map(Array.from(allOwnOrders, ([hash, orders]) => [hash, orders.filter(({loadedAt}) => !isOld(loadedAt, now, ListAge))] as const)));
    let ownListings: ReadonlyMap<string, OwnListing[]> = $state.raw(new Map());
    let getRate: GetSalesRate = $state.raw(() => null); // from saved sales
    let orders: ReadonlyMap<string, TBuyOrder> = $state.raw(new Map()); // the user's own buy orders for packs, from the saved list
    let bidding: number|null = $state(null); // the game whose current bid is loading
    let bidNote = $state.raw<{appid: number, text: string, isError: boolean}|null>(null);

    const choices = restoreChoices(ChoicesKey, {
        view: "craft" as View,
        search: "",
        profitableOnly: false,
        profitableBefore: false,
        weeklyOnly: false,
        sortColumn: "profit" as SortColumn,
        isDescending: true,
        limit: PageSize,
        account: "",
        gemBasis: "listing" as GemBasis
    });
    const isKnown = (id: string) => accounts.some(({steamId}) => steamId === id);
    let view: View = $state(choices.view);
    let wasGemsOpened: boolean = $state(choices.view === "gems"); // loading goes on when another one is picked
    let search: string = $state(choices.search);
    let profitableOnly: boolean = $state(choices.profitableOnly);
    let profitableBefore: boolean = $state(choices.profitableBefore);
    let weeklyOnly: boolean = $state(choices.weeklyOnly);
    let sortColumn: SortColumn = $state(choices.sortColumn);
    let isDescending: boolean = $state(choices.isDescending);
    let limit: number = $state(choices.limit);
    let account: string = $state(isKnown(choices.account) ? choices.account : ""); // all of them when it's empty
    let gemBasis: GemBasis = $state(choices.gemBasis in GemLabels ? choices.gemBasis : "listing");
    $effect(() => saveChoices(ChoicesKey, {view, search, profitableOnly, profitableBefore, weeklyOnly, sortColumn, isDescending, limit, account, gemBasis}));
    let notMine: number|null = $state(null); // the game that was picked, but only another account can craft now

    const packs = $derived(!account ? allPacks : allPacks.filter(({isMine, others}) =>
        account === accounts[0]!.steamId ? isMine : others.some(({steamId}) => steamId === account)));
    let isLoading: boolean = $state(false);
    let expanded: ReadonlySet<number> = $state.raw(new Set()); // rows that show everything

    // Without bids for sacks there's only the listing to go by
    // Buying a pack and selling it again takes no gems, so the choice isn't there
    const basis: GemBasis = $derived(view === "flip" || (sack && getSackPrice(sack, gemBasis) === null) ? "listing" : gemBasis);
    const columns = $derived.by(() => view === "flip" ? FlipColumns : view === "open" ? OpenColumns : getCraftColumns(basis));

    const packData = $derived({prices, bids, sold, recent, cards, notFound, isOpen, games, sack, cardTimes, results, ownOrders: allOwnOrders, ownListings, now});
    const rows = $derived(getPackRows(packs, {...packData, gemBasis: basis}));
    const allRows = $derived(!account ? rows : getPackRows(allPacks, {...packData, gemBasis: basis})); // the plan is for all accounts
    // What's saved as a result is always counted at the lowest sack listing, so results of different days compare
    const listingRows = $derived(basis === "listing" ? rows : getPackRows(packs, packData));
    const isBeforeOnly = $derived(profitableBefore && view !== "open");
    const isWeeklyOnly = $derived(weeklyOnly && view !== "open");
    const ticked = $derived([profitableOnly ? "Profitable only" : "", isWeeklyOnly ? "Sells weekly" : "", isBeforeOnly ? "Had a profit before" : ""].filter(Boolean)
        .join(", ").replace(/, (?=[^,]*$)/, " or "));
    // Only for the list, bids are loaded in the order of the rows
    const matching = $derived(rows.filter(row =>
        row.name.toLowerCase().includes(search.trim().toLowerCase()) && (!profitableOnly || isProfitable(row)) && (!isWeeklyOnly || canSell(row))));
    const before = $derived(view === "open" ? [] : matching.filter(row => getEarlierProfits(row) > 0));
    const shown = $derived(sortRows(isBeforeOnly ? before : matching, sortColumn, isDescending));

    const unpriced = $derived(rows.filter(({appid, status}) => status !== "closed" && !prices.has(appid)));
    const unchecked = $derived(rows.filter(({status}) => status === "unchecked"));
    // What's stale stays in the list with its age, and is only loaded again when the user asks for it
    const profitView: PackView = $derived(view === "gems" ? "craft" : view);
    const isDue = $derived((row: PackRow, source: "bid"|"listing"|"cards") => getOverdue(row, source, profitView, now) >= 1);
    const isSackOld = $derived(isOld(sack?.loadedAt, now));
    const isSackStale = $derived(isOld(sack?.loadedAt, now, StaleAges.busy));
    // A bid of the user's own on a sack is gone when the order is. The listing stays, so only the other two gem prices need a new one.
    const isSackBidGone = $derived(view !== "flip" && sack?.isBidGone === true);
    const needsSack = $derived(!sack || isSackStale || (isSackBidGone && gemBasis !== "listing"));
    // A result is only saved when the gem price was loaded within an hour of the bid, so bids and prices bring a new one along
    const sackRequest = $derived(needsSack || isSackOld ? 1 : 0);
    const sortOverdue = (rows: PackRow[], source: "bid"|"listing"|"cards"|"sales") => rows
        .map(row => ({row, overdue: getOverdue(row, source, profitView, now)}))
        .sort((a, b) => b.overdue - a.overdue)
        .map(({row}) => row);
    const staleBids = $derived(getStaleRows(rows, profitView, now).filter(({hash}) => !notFound.has(hash)));
    const stalePrices = $derived([
        ...rows.filter(row => row.status === "no-profit" && row.bidAt === null && isDue(row, "listing")),
        ...getStaleListings(rows, profitView, now)
    ]);
    const staleCardBatches = $derived(CardValues.getBatches(sortOverdue(rows.filter(row => row.hasCards && row.status !== "closed" && isDue(row, "cards")), "cards")
        .map(row => ({appid: row.appid, setSize: getSetSize(row)}))));
    // The lowest listing is the pack cost when it's under the gems. A stale one is loaded again from where it came.
    const staleCosts = $derived(rows.filter(row => row.isBought && isDue(row, "listing")));
    // The same goes for a bid that says a buy order for the pack can still pay
    const oldBids = $derived(view === "open"
        ? sortOverdue(rows.filter(row => !notFound.has(row.hash) && ((row.isBought && row.isListingFromBid && isDue(row, "listing")) || (row.canBidToOpen && isDue(row, "bid")))), "bid")
        : staleBids);
    const oldPrices = $derived(sortOverdue(view === "open" ? staleCosts.filter(({isListingFromBid}) => !isListingFromBid) : stalePrices, "listing"));
    // Sales are the requests Steam allows fewest of. A pack with a stale bid gets a newer bid first, it may not need them after that.
    const neededSales = $derived(rows.filter(row => needsSales(row, view === "flip")));
    const missingSales = $derived(neededSales.filter(({soldRecently}) => soldRecently === null));
    const canLoadSales = $derived((row: PackRow) => !isDue(row, "bid") && !unreadable.has(row.hash));
    const withoutSales = $derived(missingSales.filter(canLoadSales));
    const staleSales = $derived(sortOverdue(neededSales.filter(row => row.isSalesStale && canLoadSales(row)), "sales"));
    const cardBatches = $derived(CardValues.getBatches(rows
        .filter(row => !row.hasCards && row.status !== "closed")
        .map(row => ({appid: row.appid, setSize: getSetSize(row)}))));

    // The same goes for cards, stale prices are loaded again before any of their sales
    const withDearCards = $derived(sortRows(rows, "openProfit", true).filter(({cardsToCheck}) => cardsToCheck.length > 0));
    const cardsToCheck = $derived(withDearCards
        .filter(row => !isDue(row, "cards"))
        .flatMap(row => row.cardsToCheck)
        .filter(hash => !unreadable.has(hash)));
    const getSalesOverdue = (hash: string) => {
        const {loadedAt = 0, staleAt = 0} = recent[hash] ?? {};
        return (now - loadedAt) / (staleAt - loadedAt);
    };
    const staleCardSales = $derived(rows
        .filter(row => !isDue(row, "cards"))
        .flatMap(row => row.staleCardSales)
        .filter(hash => !unreadable.has(hash))
        .sort((a, b) => getSalesOverdue(b) - getSalesOverdue(a)));

    // Every text that points to the button uses this name for what it loads
    const step = $derived.by(() => unpriced.length > 0 ? "prices"
        : needsSack ? "gem price"
        : view === "open" && cardBatches.length > 0 ? "cards"
        : view === "open" && cardsToCheck.length > 0 ? "card sales"
        : view === "open" && staleCardBatches.length > 0 ? "newer cards"
        : view !== "open" && unchecked.length > 0 ? "bids"
        : view !== "open" && withoutSales.length > 0 ? "sales"
        : oldBids.length > 0 ? "newer bids" : oldPrices.length > 0 ? "newer prices"
        : view === "open" && staleCardSales.length > 0 ? "newer card sales"
        : view !== "open" && staleSales.length > 0 ? "newer sales"
        : isSackBidGone ? "gem price" : null);
    const requests = $derived.by(() => {
        switch (step) {
            case "prices": return Math.ceil(unpriced.length / PacksPerSearch) + sackRequest;
            case "gem price": return 1;
            case "cards": return cardBatches.length;
            case "newer cards": return staleCardBatches.length;
            case "card sales": return cardsToCheck.length;
            case "newer card sales": return staleCardSales.length;
            case "bids": return unchecked.length + sackRequest;
            case "newer bids": return oldBids.length + sackRequest;
            case "newer prices": return Math.ceil(oldPrices.length / PacksPerSearch) + sackRequest;
            case "newer sales": return staleSales.length;
            default: return withoutSales.length;
        }
    });

    // One request can have the prices of many packs, so the button gives both numbers
    const what = $derived.by(() => {
        switch (step) {
            case "prices": return `prices for ${countOf(unpriced.length, "pack")}`;
            case "gem price": return step;
            case "cards": return `cards for ${countOf(cardBatches.flat().length, "pack")}`;
            case "newer cards": return `newer cards for ${countOf(staleCardBatches.flat().length, "pack")}`;
            case "card sales": return `card sales for ${countOf(cardsToCheck.length, "card")}`;
            case "newer card sales": return `newer card sales for ${countOf(staleCardSales.length, "card")}`;
            case "newer sales": return `newer sales for ${countOf(staleSales.length, "pack")}`;
            case "bids": return `bids for ${countOf(unchecked.length, "pack")}`;
            case "newer bids": return `newer bids for ${countOf(oldBids.length, "pack")}`;
            case "newer prices": return `newer prices for ${countOf(oldPrices.length, "pack")}`;
            default: return `sales for ${countOf(withoutSales.length, "pack")}`;
        }
    });

    // What the user has to do before the rest can be loaded. Packs that are left out for another reason aren't worth a line.
    const leftOut = $derived.by(() => {
        const needs = (amount: number, what: string) => amount > 0 ? `${countOf(amount, "pack")} ${amount === 1 ? "needs" : "need"} ${what} first.` : "";
        const failed = (amount: number, unit: string) => amount > 0 ? `The sales of ${countOf(amount, unit)} failed to load. Reload this page to try again.` : "";
        const isUnreadable = (hash: string) => unreadable.has(hash);
        switch (step) {
            case "prices":
            case "bids":
            case "newer bids":
            case "newer prices": return sackRequest ? "One request is for the gem price." : "";
            case "sales": return [
                needs(missingSales.filter(row => isDue(row, "bid")).length, "a newer bid"),
                failed(missingSales.filter(row => !isDue(row, "bid") && isUnreadable(row.hash)).length, "pack")
            ].filter(Boolean).join(" ");
            case "card sales": return [
                needs(withDearCards.filter(row => isDue(row, "cards")).length, "newer card prices"),
                failed(withDearCards.filter(row => !isDue(row, "cards")).flatMap(({cardsToCheck}) => cardsToCheck).filter(isUnreadable).length, "card")
            ].filter(Boolean).join(" ");
            default: return "";
        }
    });

    // Loose gems under a sack can't be sold, and only the ones that can be traded can go into a sack
    const sackable = $derived(held ? Math.floor(held.tradable / 1000) * 1000 : 0);
    // Down the list as it's sorted, the packs this account can craft today.
    // A pack made with gems that can't be traded gets their restriction, it can't be sold either.
    const craftable = $derived(shown.filter(({isMine, availableAt}) => isMine && availableAt === null));
    const covered = $derived.by(() => {
        let left = held?.tradable ?? 0;
        let count = 0;
        for (const {gems} of craftable) {
            if (gems > left) {
                break;
            }
            left -= gems;
            count++;
        }
        return count;
    });

    function getHeldNote(): string {
        const amount = sackable > 0 ? sackable.toLocaleString("en-US") : "none";
        if (craftable.length === 0) {
            return `${sackable > 0 ? amount : "None"} of your tradable gems could be sold.`;
        }
        // The rows at the top can be another account's, or crafted today already
        const packs = covered > 0 ? `cover ${countOf(covered, "pack")}` : "don't cover the first pack";
        return `Your tradable gems ${packs} you can craft today, and ${amount} could be sold.`;
    }

    /** On how many of the last days it was checked it had a profit, for what's compared */
    function getPastProfits({pastProfits, pastFlips}: PackRow): number {
        return view === "flip" ? pastFlips : pastProfits;
    }

    /** The user sold a pack to the bid that was loaded. What's left isn't what that day came to. */
    function isFilled({hash}: PackRow): boolean {
        return bids[hash]?.isFilled === true;
    }

    /** Without the check of the bid that's in the list right now, its profit is there to see */
    function getEarlierProfits(row: PackRow): number {
        const {lastCheck, bidAt} = row;
        const isShown = lastCheck !== null && lastCheck.at === bidAt && !isFilled(row) && (view === "flip" ? isFlipProfit(lastCheck) : isCraftProfit(lastCheck));
        return getPastProfits(row) - (isShown ? 1 : 0);
    }

    /** A profit if listed is worked out from past sales, so a line below it says which kind it was */
    function getPastNote(row: PackRow): string {
        const what = view === "flip" ? "a profit if listed" : "a profit";
        return row.pastChecks === 1
            ? `Had ${what} on the last checked day`
            : `Had ${what} on ${getPastProfits(row)} of ${row.pastChecks} checked days`;
    }

    function getPastKinds({pastProfits, pastBidProfits}: PackRow): string {
        const listed = pastProfits - pastBidProfits;
        return [
            pastBidProfits > 0 ? `${pastBidProfits} from the highest bid` : "",
            listed > 0 ? `${listed} only if listed` : ""
        ].filter(Boolean).join(", ");
    }

    function isProfitable(row: PackRow, needsWeekly: boolean = isWeeklyOnly): boolean {
        const {listProfit, flipProfit, buyProfit, openProfit, canBidToOpen} = row;
        const listed = needsWeekly && !isSoldWeekly(row) ? [] : view === "flip" ? [flipProfit, buyProfit] : [listProfit];
        return (view === "open" && canBidToOpen) || (view === "flip" ? listed : view === "open" ? [openProfit] : [getBidProfit(row), ...listed]).some(amount => (amount ?? 0) > 0);
    }

    /** About every week when it's listed. A profit from the highest bid has its buyer already. */
    function canSell(row: PackRow): boolean {
        return isSoldWeekly(row) || (view === "craft" && (getBidProfit(row) ?? 0) > 0);
    }

    /** Something it's worked out from should be loaded again. It looks less certain than the others then. */
    function isProfitStale(row: PackRow, key: "profit"|"listProfit"|"flipProfit"|"buyProfit"|"openProfit"): boolean {
        switch (key) {
            case "profit": return isSackStale || isDue(row, "bid");
            case "listProfit": return isSackStale || row.isSalesStale || isDue(row, "listing");
            case "flipProfit": return row.isSalesStale || isDue(row, "bid") || isDue(row, "listing");
            case "buyProfit": return row.isSalesStale || isDue(row, "listing");
            case "openProfit": return isDue(row, "cards") || row.staleCardSales.length > 0 || (row.isBought ? isDue(row, "listing") : isSackStale);
        }
    }

    /** This account's order from a list that's over an hour old */
    function getOlderOrder({hash}: PackRow): OwnOrder|undefined {
        return orders.has(hash) ? undefined : ownOrders.get(hash)?.find(own => own.steamId === steamId && own.currency === currency);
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
        // However old they are, the list shows the age. An order only uses current ones, see bidToOpen.
        const [saved, savedOrders, page, rates] = await Promise.all([
            getSavedPackData(steamId),
            steamId ? BuyOrders.getSaved(steamId) : null,
            readPage().catch(e => {
                console.error(e);
                return null;
            }),
            getSalesRates(CommunityAppid)
        ]);
        getRate = rates;
        if (page) {
            ownPacks = page.packs;
        }
        held = page?.gems ?? null;
        orders = new Map((savedOrders ?? [])
            .filter(order => order.appid === CommunityAppid && order.quantity > 0 && order.currency === currency)
            .map(order => [order.marketHash, order]));
        now = Date.now();
        ({prices, bids, sold, recent, cards, cardTimes, notFound, isOpen, games, results, sack, ownOrders: allOwnOrders, ownListings} = saved);
    }

    async function saveResults(): Promise<void> {
        const saved = await PackResults.record(getPackChecks(listingRows, {bids, sack}));
        if (saved) {
            results = saved;
        }
    }

    /** Reads what's saved, sends nothing */
    async function update(): Promise<void> {
        await loadSaved();
        await saveResults();
    }

    const getPriceTasks = (rows: PackRow[]): LoadTask[] => Array.from({length: Math.ceil(rows.length / PacksPerSearch)}, (_, i) => ({
        type: "packs",
        packs: rows.slice(i * PacksPerSearch, (i + 1) * PacksPerSearch).map(pack => ({appid: pack.appid, hash: getPackHash(pack)}))
    }));
    const getBidTasks = (rows: PackRow[]): LoadTask[] => rows.map(({hash, needsStatus, outdatedBidAt}) => ({
        type: "bid", appid: CommunityAppid, hash, needsStatus, newerThan: outdatedBidAt ?? undefined, checksStatus: true, rememberMissing: true
    }));
    const getSalesTasks = (hashes: string[], newerThan?: number): LoadTask[] => hashes.map(hash => ({type: "sales", hash, newerThan}));
    const getCardTasks = (batches: CardGame[][]): LoadTask[] => batches.map(games => ({type: "cards", games}));

    /** In the order they're sent. The packs that could make the most come first, so stopping early leaves those current. */
    function getTasks(): LoadTask[] {
        const sackTasks: LoadTask[] = sackRequest ? [{type: "sack"}] : []; // first, the prices are no use without it
        switch (step) {
            case "prices": return [...sackTasks, ...getPriceTasks(unpriced)];
            case "gem price": return [{type: "sack"}];
            case "bids": return [...sackTasks, ...getBidTasks(unchecked)];
            case "cards": return getCardTasks(cardBatches);
            case "card sales": return getSalesTasks(cardsToCheck);
            case "newer bids": return [...sackTasks, ...getBidTasks(oldBids)];
            case "newer prices": return [...sackTasks, ...getPriceTasks(oldPrices)];
            case "newer cards": return getCardTasks(staleCardBatches);
            case "newer card sales": return getSalesTasks(staleCardSales);
            case "newer sales": return getSalesTasks(staleSales.map(({hash}) => hash));
            case "sales": return getSalesTasks(withoutSales.map(({hash}) => hash));
            default: return [];
        }
    }

    /** For the packs in the list, so its ticks and the search make it shorter. Everything with an age, whether it's stale or not. */
    const newer = $derived.by((): Update|null => {
        const list = matching.filter(({status, hash}) => status !== "closed" && status !== "not-found" && !notFound.has(hash));
        const times: number[] = [];
        const isAged = (time: number|null|undefined) => {
            if (!isOld(time, now)) {
                return false;
            }
            times.push(time!);
            return true;
        };
        const forBids = new Set(view === "open"
            ? list.filter(row => (row.openBid !== null && isAged(row.bidAt)) || (row.isBought && row.isListingFromBid && isAged(row.listingAt)))
            : list.filter(row => (row.status === "checked" || row.status === "no-bids") && isAged(row.bidAt)));
        const forPrices = list.filter(row => !forBids.has(row) && (view !== "open" || row.isBought) && isAged(row.listingAt));
        const forCards = view === "open" ? list.filter(row => row.hasCards && isAged(row.cardsAt)) : [];
        const getSales = (row: PackRow) => [
            ...row.soldRecently !== null && (view !== "open" || row.openBid !== null) && isAged(row.salesAt) ? [row.hash] : [],
            ...view === "open" ? (row.cards?.checked ?? []).filter(hash => isAged(recent[hash]?.loadedAt)) : []
        ].filter(hash => !unreadable.has(hash));
        const forSales = list.map(row => ({row, hashes: getSales(row)})).filter(({hashes}) => hashes.length > 0);
        if (isSackOld) {
            times.push(sack!.loadedAt);
        }
        // Not asked for again with the rest, or one that always fails would never let the list be done
        const failed = [...new Set(view === "open" ? withDearCards.flatMap(({cardsToCheck}) => cardsToCheck) : missingSales.map(({hash}) => hash))]
            .filter(hash => unreadable.has(hash));

        const packCount = new Set([...forBids, ...forPrices, ...forCards, ...forSales.map(({row}) => row)]).size;
        return times.length + failed.length === 0 ? null : {
            target: packCount > 0 ? `${countOf(packCount, "pack")} in this list` : isSackOld ? "gem price" : "",
            what: packCount > 0 ? "newer prices and sales" : isSackOld ? "gem price" : "sales",
            oldest: times.length > 0 ? Math.min(...times) : null,
            failed: failed.length > 0 ? `the sales of ${countOf(failed.length, view === "open" ? "card" : "pack")}` : "",
            tasks: [
                ...isSackOld ? [{type: "sack" as const}] : [],
                ...getCardTasks(CardValues.getBatches(forCards.map(row => ({appid: row.appid, setSize: getSetSize(row)})))),
                ...getBidTasks([...forBids]),
                ...getPriceTasks(forPrices),
                ...getSalesTasks([...new Set([...forSales.flatMap(({hashes}) => hashes), ...failed])], now - FreshAge)
            ],
            keepSack: forBids.size > 0
        };
    });

    /** @param skipped Items whose sales failed to load, or every click would ask for them again */
    async function onchange(skipped: string[]): Promise<void> {
        if (skipped.some(hash => !unreadable.has(hash))) {
            unreadable = new Set([...unreadable, ...skipped]);
        }
        await loadSaved();
        const isMissing = (hash: string) => !recent[hash] || isOld(recent[hash].loadedAt, now);
        if ([...unreadable].some(hash => !isMissing(hash))) { // another try worked
            unreadable = new Set([...unreadable].filter(isMissing));
        }
    }

    async function onloaded(): Promise<void> {
        await update().catch(e => console.error(e));
        window.dispatchEvent(new Event(PacksChanged));
    }

    /**
     * Steam's page for buying several items, with the one pack. FMultibuyBids fills in the bid there, placing it stays the user's click.
     * The bid is at most 5 minutes old by then. One that went up past what the cards bring leaves the list as it is, with a line that says so.
     */
    async function bidToOpen(row: PackRow, choice: BidChoice): Promise<void> {
        // The limit is only as good as the card prices, old ones turn the buttons off
        const hasOldCards = () => isOld(row.cardsAt, now = Date.now());
        if (hasOldCards()) {
            return;
        }
        bidding = row.appid;
        bidNote = null;
        try {
            const fresh = await MarketBids.getForOrder(CommunityAppid, row.hash, {currency});
            if (fresh.currency !== currency) {
                throw new Error(`The bid isn't in ${currency}`);
            }
            bids = {...bids, [row.hash]: fresh};
            if (hasOldCards()) { // it can wait behind other requests
                return;
            }
            const limit = row.openBidLimit ?? 0;
            const smart = getSmartBid(fresh, (await getSalesRates(CommunityAppid))(row.hash)).type;
            const type = choice !== "smart" ? choice : getBidPrice(fresh, smart) > limit ? "lowest" : smart;
            const price = getBidPrice(fresh, type);
            if (price > limit) {
                bidNote = {appid: row.appid, isError: false, text: `The highest bid went up. A bid of ${formatPackPrice(price / 100, currency)} is over the limit of ${formatPackPrice(limit / 100, currency)}.`};
                return;
            }
            const url = new URL("https://steamcommunity.com/market/multibuy");
            url.searchParams.set("appid", String(CommunityAppid));
            url.searchParams.append("items[]", row.hash);
            url.searchParams.append("qty[]", "1");
            window.location.href = url.href + BidHashes[type];
        } catch (e) {
            console.error(e);
            bidNote = {appid: row.appid, isError: true, text: getLoadError(e, "Couldn't load the current bid. Wait a minute, then try again.")};
        } finally {
            bidding = null;
        }
    }

    /** For one pack. An order needs them newer than the list does. */
    async function loadCardsOf(row: PackRow): Promise<void> {
        bidding = row.appid;
        bidNote = null;
        try {
            await CardValues.load([{appid: row.appid, setSize: getSetSize(row)}], {});
        } catch (e) {
            console.error(e);
            bidNote = {appid: row.appid, isError: true, text: getLoadError(e, "Couldn't load the cards. Wait a minute, then try again.")};
        } finally {
            await onloaded();
            bidding = null;
        }
    }

    /** For one pack. The list only loads the bids of packs that could make a profit when crafted, a buy order can pay for others too. */
    async function loadBid({appid, hash, needsStatus, outdatedBidAt}: PackRow): Promise<void> {
        bidding = appid;
        bidNote = null;
        try {
            // Steam keeps the old bids of a pack that can't be sold anymore
            const canBeSold = !needsStatus || await MarketStatus.getSavedOrFetch(CommunityAppid, hash);
            if (canBeSold) {
                const bid = await MarketBids.getSavedOrFetch(CommunityAppid, hash, undefined, {currency, newerThan: outdatedBidAt ?? undefined, rememberMissing: true});
                if (bid.currency !== currency) {
                    throw new Error(`The bid isn't in ${currency}`);
                }
                if (bid.lowestListing <= 0 && !needsStatus) {
                    await MarketStatus.getSavedOrFetch(CommunityAppid, hash);
                }
            }
        } catch (e) {
            if (!(e instanceof ItemNotFoundError)) { // that one is saved, the row says it
                console.error(e);
                bidNote = {appid, isError: true, text: getLoadError(e, "Couldn't load the bid. Wait a minute, then try again.")};
            }
        } finally {
            await onloaded();
            bidding = null;
        }
    }

    /** What's for sale came from a search. A row with a bid shows the age of that one. */
    function hasPriceOnly({status}: PackRow): boolean {
        return status === "no-profit" || status === "unchecked" || status === "unknown";
    }

    /** Numbers start with the highest, names with A */
    function sortBy(column: SortColumn): void {
        isDescending = column === sortColumn ? !isDescending : column !== "name";
        sortColumn = column;
    }

    /** From the list on a phone, which has both directions of each */
    function pickSort(value: string): void {
        const [column, direction] = value.split(" ") as [SortColumn, string];
        sortColumn = column;
        isDescending = direction === "down";
    }

    function toggle(appid: number): void {
        const rows = new Set(expanded);
        if (!rows.delete(appid)) {
            rows.add(appid);
        }
        expanded = rows;
    }

    /** When the oldest number of a row was loaded, null when all are from the last hour. The opened row has a time at each. */
    function getOldest(row: PackRow): number|null {
        const times = view === "open"
            ? [row.isBought ? row.listingAt : null, row.cardsAt, row.cardSalesAt, row.openBid !== null ? row.bidAt : null, row.openBid !== null && row.soldRecently !== null ? row.salesAt : null]
            : [hasPriceOnly(row) ? row.listingAt : row.bidAt, row.soldRecently !== null ? row.salesAt : null, view === "flip" && getFlip(row).way === "listing" ? row.listingAt : null];
        const old = times.filter(time => time !== null && isOld(time, now)) as number[];
        return old.length > 0 ? Math.min(...old) : null;
    }

    function countOf(amount: number, unit: string): string {
        return `${amount.toLocaleString("en-US")} ${unit}${amount === 1 ? "" : "s"}`;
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
        if (row.bid === null) {
            return row.canBuyToSell && row.soldRecently === null ? "No bids, sales not loaded" : "No bids";
        }
        return getListNote(row, true);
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

    /** Steam's own text says when a pack can be crafted again. One that was made on this page doesn't have it. */
    function getReadyNote({availableAt, readyAt}: {availableAt: string|null, readyAt?: number|null}): string {
        return availableAt ? ` Available again ${availableAt}.` : readyAt && readyAt > now ? ` Available again by ${formatReadyTime(readyAt)}.` : "";
    }

    function getCrafters({isMine, others}: PackRow): string {
        const names = [...isMine ? [accounts[0]!] : [], ...others].map(getAccountLabel);
        return names.length < 2 ? names.join() : `${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}`;
    }

    onMount(() => {
        const refresh = async () => {
            if (!isLoading && document.visibilityState === "visible") {
                await update().catch(e => console.error(e));
            }
        };
        holdPage(refresh());
        document.addEventListener("visibilitychange", refresh);
        window.addEventListener(PacksChanged, refresh);
        const timer = setInterval(refresh, 60 * 1000); // prices get older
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

{#snippet age(what: string, loadedAt: number|null)}
    {#if loadedAt !== null && isOld(loadedAt, now)}
        <div class="note age extra">{what} loaded {formatAge(loadedAt, now)}</div>
    {/if}
{/snippet}

<!-- What the user's accounts already have for sale and want to buy, from the last time each of them was signed in -->
{#snippet listings(row: PackRow)}
    {#each row.ownListings as {steamId, name, copies, loadedAt} (steamId)}
        <div class="note own extra">{getAccountLabel({steamId, name})} had {copies.toLocaleString("en-US")} for sale {formatAge(loadedAt, now)}</div>
    {/each}
    {#if row.ownListings.length > 1}
        <div class="note own extra">Your accounts compete here.</div>
    {/if}
{/snippet}

{#snippet order({steamId, name, quantity, price, loadedAt}: OwnOrder)}
    {@const age = formatAge(loadedAt, now)}
    {age}, {getAccountLabel({steamId, name})} had a buy order for {quantity.toLocaleString("en-US")} at {formatPackPrice(price / 100, currency)}.
{/snippet}

{#snippet ownBid(row: PackRow)}
    {#if row.ownBids.length > 0}
        <div class="note own">
            The highest bid may be your own.
            <span class="extra">{#each row.ownBids as own (own.steamId)}{@render order(own)}{/each}</span>
        </div>
        <div class="note own extra">
            {#if row.otherBid === null}
                Other bids aren't known.
            {:else if row.otherBid === 0}
                Nobody else wants it.
            {:else if row.otherProfit !== null}
                Sold to the best other bid, {formatPackPrice(row.otherBid / 100, currency)}.
            {/if}
        </div>
    {/if}
{/snippet}

<!-- For the views where the user would place an order. The one of this account is shown apart from these. -->
{#snippet otherOrders(row: PackRow)}
    {#each (ownOrders.get(row.hash) ?? []).filter(own => own.steamId !== steamId && own.currency === currency) as own (own.steamId)}
        <div class="note own">
            {@render order(own)}
        </div>
    {/each}
{/snippet}

<!-- The signed-in account's. An older one can be filled since, but the highest bid can also be this one. Its market page renews it. -->
{#snippet myOrder(row: PackRow)}
    {@const own = orders.get(row.hash)}
    {@const older = getOlderOrder(row)}
    {#if own}
        <div class="note order">Your buy order: {own.quantity.toLocaleString("en-US")} at {formatPackPrice(own.price / 100, currency)}</div>
    {:else if older}
        <div class="note order">{@render order(older)}</div>
    {/if}
{/snippet}

{#snippet forSale(row: PackRow)}
    {row.forSale?.toLocaleString("en-US") ?? ""}
    {#if row.stockDays !== null && row.forSale}
        <div class="note stock extra" title="The copies for sale, at any price, divided by the sales per day of the last 30 days.">
            {row.stockDays < 1 ? "Under a day of sales listed" : `About ${countOf(row.stockDays, "day")} of sales listed`}
        </div>
    {/if}
    {#if row.fewListed}
        <div class="note thin extra">
            {row.forSale === 1 ? "One listing sets the price" : `${row.forSale} listings set the price`}
        </div>
    {/if}
    {#if row.listingRatio !== null}
        <div class="note thin extra" title="The usual price is what people paid in the last 90 days.">
            Lowest listing is {row.listingRatio.toFixed(1)} times the usual price
        </div>
    {/if}
    {@render listings(row)}
{/snippet}

<!-- They aren't counted as buyers, so the numbers differ from Steam's page -->
{#snippet lowerOrders(row: PackRow)}
    {#each row.ownOrders as own (own.steamId)}
        <div class="note own extra">{@render order(own)}</div>
    {/each}
{/snippet}

<!-- With two accounts the second pack sells to the next bid, the highest one often wants a single copy -->
{#snippet copies(row: PackRow)}
    {#if row.crafters > 1 && row.profit !== null && row.ownBids.length === 0}
        {@const hasOwn = row.ownOrders.length > 0}
        {#if row.wantedByOthers !== null && row.wantedByOthers < row.crafters}
            <div class="note copies">Only {row.wantedByOthers} wanted{hasOwn ? " by others" : ""}, {row.crafters} accounts can craft it</div>
            {@render lowerOrders(row)}
        {:else if row.profitForAll !== null && row.nextBid !== null}
            <div class="note copies extra" title="Each pack sold to the best bid that's left, after fees and the gems.">
                {formatProfit(row.profitForAll, currency)} for {row.crafters} packs
            </div>
            <div class="note copies extra">{row.topCopies} wanted at the highest bid, the next bid{hasOwn ? " by others" : ""} is {formatPackPrice(row.nextBid / 100, currency)}</div>
            {@render lowerOrders(row)}
        {:else if row.topCopies !== null && row.topCopies < row.crafters}
            <div class="note copies extra">{row.topCopies} wanted at the highest bid, {row.crafters} accounts can craft it</div>
            {@render lowerOrders(row)}
        {/if}
    {/if}
{/snippet}

<!-- The lowest listing as a way into the flip, when people usually paid enough more to cover the fees -->
{#snippet under(row: PackRow)}
    {@const hasProfit = row.buyProfit !== null && row.buyProfit > 0}
    {@const {way, profit} = getFlip(row)}
    {#if way === "listing"}
        <div class="note under">Buy at {formatPackPrice(row.listing! / 100, currency)}</div>
        {#if row.listingCopies !== null}
            <div class="note under extra">{row.listingCopies.toLocaleString("en-US")} for sale at this price</div>
        {/if}
        {#if row.flipProfit !== null && row.flipProfit > 0}
            <div class="note under extra">{formatProfit(row.flipProfit, currency)} with a bid of {formatPackPrice(row.bid! / 100, currency)}</div>
        {/if}
    {:else if profit !== null}
        <div class="note under">Bid {formatPackPrice(row.bid! / 100, currency)}</div>
    {/if}
    {#if (hasProfit || row.isCheap) && row.usualPrice !== null && row.listing !== null}
        {#if way === "bid"}
            {#if hasProfit}
                <div class="note under extra">{formatProfit(row.buyProfit!, currency)} if bought at the lowest listing</div>
            {/if}
            <div class="note under extra">
                {row.listingCopies !== null ? `${row.listingCopies.toLocaleString("en-US")} for sale at` : "Listed at"} {formatPackPrice(row.listing / 100, currency)}
            </div>
            {#if hasProfit && row.nextListing !== null}
                <div class="note under extra">Next listing {formatPackPrice(row.nextListing / 100, currency)}</div>
            {/if}
        {/if}
        {#if row.isSellingLess && row.soldRecently !== null && row.soldLong !== null}
            <div class="note under extra">Sells less than before: {row.soldRecently.toLocaleString("en-US")} in 30 days, {row.soldLong.toLocaleString("en-US")} in 90 days</div>
        {/if}
        {#if !row.isListingFromBid}
            {@render age("Price", row.listingAt)}
        {/if}
    {/if}
{/snippet}

{#snippet trend(row: PackRow)}
    {#if row.trend !== null}
        <!-- In whole percents, 1.15 - 1 is a little under 0.15 -->
        {@const change = Math.round(row.trend * 100) - 100}
        {#if Math.abs(change) >= TrendStep}
            <div class="note trend extra" title="The middle price of the last 30 days against the one of the last 90 days.">
                Sells {Math.abs(change)}% {change < 0 ? "lower" : "higher"} than over 90 days
            </div>
        {/if}
    {/if}
{/snippet}

<!-- The count of 24 hours is only shown for an hour, so just the sales of 30 and 90 days have an age -->
{#snippet sales(row: PackRow)}
    {#if row.sold !== null || row.soldRecently !== null}
        {row.sold?.toLocaleString("en-US") ?? ""}
        {#if row.soldRecently !== null}
            {#if row.soldRecently > 0 || row.soldLong === null}
                <div class="note">{row.soldRecently.toLocaleString("en-US")} in 30 days</div>
            {:else}
                <div class="note">{row.soldLong.toLocaleString("en-US")} in 90 days</div>
            {/if}
            {#if row.sellingDays !== null && row.soldRecently > 0}
                <div class="note rhythm extra">Sold on {row.sellingDays} of 30 days</div>
            {/if}
            {#if row.lastSaleAt !== null && getDaysSince(row.lastSaleAt, now) >= 2}
                <div class="note rhythm extra">Last sale {getDaysSince(row.lastSaleAt, now)} days ago</div>
            {/if}
            {#if getLongGap(row.longestGap, row.lastSaleAt, now) !== null}
                <div class="note rhythm extra">Longest gap {row.longestGap} days</div>
            {/if}
            {#if row.listPrice === null}
                {@render age("Sales", row.salesAt)}
            {/if}
        {/if}
    {/if}
{/snippet}

<section aria-labelledby="as-pack-profit">
    <h3 id="as-pack-profit">Profit by booster pack</h3>
    <div class="settings">
        <label>
            Ways to profit
            <select name="as-profit-view" value={view} onchange={e => pickView(e.currentTarget.value as View)}>
                {#each Views as {key, label} (key)}<option value={key}>{label}</option>{/each}
            </select>
        </label>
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
        {#if sack && (view === "craft" || view === "open")}
            <label>
                Gems priced at
                <select name="as-gem-price" value={basis} onchange={e => gemBasis = e.currentTarget.value as GemBasis}>
                    {#each GemChoices as {key, label} (key)}
                        {@const price = getSackPrice(sack, key)}
                        <option value={key} disabled={price === null}>{label}{price !== null ? `, ${formatAmount(price)} per 1,000` : sack.isBidGone ? ", bid not known" : ", no bids"}</option>
                    {/each}
                </select>
                {#if isSackOld}<span class="note sack-age">Gem price loaded {formatAge(sack.loadedAt, now)}.</span>{/if}
            </label>
        {/if}
    </div>
    {#each others.filter(({steamId}) => !account || steamId === account) as other (other.steamId)}
        <p class="note seen">{getAccountLabel(other)}'s packs are from {formatAge(other.savedAt, now)}.</p>
    {/each}

    {#if wasGemsOpened}
        <div hidden={view !== "gems"}>
            <GemItemList packs={packs.filter(({appid}) => games.get(appid) !== false)} />
        </div>
    {/if}

    <div hidden={view === "gems"}>
    <p class="intro">
        {#if view === "flip"}
            Buy at the highest bid, sell at the usual price.
        {:else if view === "open"}
            Three average cards at their lowest listings, minus fees and the cheapest way to get the pack.
        {:else if basis === "held"}
            Profit over selling the gems, after fees.
        {:else}
            Profit after fees and the cost of the gems.
        {/if}
    </p>
    <details>
        <summary>How profit is worked out</summary>
        <p>
            {#if view === "flip"}
                The usual price is what people recently paid. A cheaper listing sells first, so the profit counts at that one.
                Packs with fewer than {MinSales} sales in 90 days get no price.
                Bids are only loaded for packs that could also profit when crafted. Open the market page for others.
            {:else if view === "open"}
                A card listed far above its set, or with {FewListings} or fewer for sale, counts at the set's middle price at most until its sales are loaded.
                A pack that only pays because of one expensive card counts without it.
                "Bid up to", the most a bid can pay, never counts such a card. Foil cards aren't counted.
            {:else}
                "{GemLabels[basis].profit}" sells to the highest bid.
                "Profit if listed" uses recent sale prices, or the lowest listing if that's lower.
                Packs with fewer than {MinSales} sales in 90 days get no price.
            {/if}
        </p>
    </details>

    {#if sack && basis === "held" && held && view !== "flip"}
        <p class="note gem-note">{getHeldNote()}</p>
    {/if}

    <LoadBar {step} {what} {requests} {leftOut} delay={step?.endsWith("sales") ? SalesDelay : RequestDelay} source="packs" keepSack={step?.endsWith("bids")} update={newer} getGame={appid => rows.find(row => row.appid === appid)?.name} {getTasks} {onchange} {onloaded} bind:isLoading
             note={view !== "open" && unchecked.length > 0 && (step === "prices" || step === "gem price") ? "Bids come next." : ""} />

    {#if view === "craft" && accounts.length > 0 && sack}
        <CraftPlan rows={allRows} {accounts} shown={account} {others} {held} {sack} {currency} {now} {step} {basis} isStale={isProfitStale} canSwitch={id => appAccounts?.steamIds.includes(id) ?? false}
                   switchTo={(id, appid) => appAccounts?.switchTo(id, appid)} {pick} />
    {/if}

    <div class="bar">
        <input type="search" placeholder="Search by game" aria-label="Search by game" bind:value={search}>
        <label><input type="checkbox" bind:checked={profitableOnly}> Profitable only</label>
        {#if view !== "open"}
            <label><input type="checkbox" class="weekly" bind:checked={weeklyOnly}> Sells weekly</label>
            <label>
                <input type="checkbox" class="before" bind:checked={profitableBefore}> Had a profit before{before.length > 0 ? ` (${before.length})` : ""}
            </label>
        {/if}
        <!-- In place of the column names on a phone -->
        <div class="sort-by">
            <select aria-label="Sort by" value="{sortColumn} {isDescending ? "down" : "up"}" onchange={e => pickSort(e.currentTarget.value)}>
                {#each columns as {key, label} (key)}
                    {#each key === "name" ? ["up", "down"] : ["down", "up"] as direction (direction)}
                        <option value="{key} {direction}">Sort by {label.toLowerCase()}, {key === "name" ? (direction === "up" ? "A to Z" : "Z to A") : direction === "down" ? "highest first" : "lowest first"}</option>
                    {/each}
                {/each}
            </select>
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
                    <td></td>
                </tr>
            </thead>
            <tbody>
                {#each shown.slice(0, limit) as row (row.appid)}
                    {@const isExpanded = expanded.has(row.appid)}
                    {@const oldest = getOldest(row)}
                    <tr class:expanded={isExpanded}>
                        <td>
                            <div class="name">
                                <a class="market btn_grey_grey btn_small_thin" href={getMarketUrl(row.appid, row.hash, row.status === "not-found")}
                                   target="_blank" rel="noopener" aria-label="Market page of {row.name}'s booster pack"><span>Market</span></a>
                                <a class="market btn_grey_grey btn_small_thin" href={getBadgeUrl(row.appid)}
                                   target="_blank" rel="noopener" aria-label="Badge page of {row.name}"><span>Badge</span></a>
                                <div>
                                    <button type="button" class="game" title={row.isMine ? "Select this game in the form above" : undefined} onclick={() => pick(row)}>{row.name}</button>
                                    {#if row.availableAt !== null}
                                        <span class="note">Crafted already{accounts.length > 0 ? ` on ${getAccountLabel(accounts[0]!)}` : ""}.{getReadyNote(row)}{row.readyAt && row.readyAt <= now ? " Reload this page to craft it." : ""}</span>
                                    {/if}
                                    {#if accounts.length > 0}
                                        <div class="note" class:extra={view !== "craft"}>Craft with {getCrafters(row)}</div>
                                        {#each row.others.filter(({availableAt}) => availableAt !== null) as other (other.steamId)}
                                            <div class="note">Crafted already on {getAccountLabel(other)}.{getReadyNote(other)}</div>
                                        {/each}
                                    {/if}
                                    {#if oldest !== null && !isExpanded}
                                        <div class="note oldest">Oldest numbers from {formatAge(oldest, now)}</div>
                                    {/if}
                                    {#if view !== "open" && getEarlierProfits(row) > 0}
                                        <div class="note past" class:extra={!isBeforeOnly}>{getPastNote(row)}</div>
                                        {#if view === "craft"}
                                            <div class="note past" class:extra={!isBeforeOnly}>{getPastKinds(row)}</div>
                                        {/if}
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
                            <td class="number detail" data-label="For sale">{@render forSale(row)}</td>
                            <td class="number detail" data-label="Wanted">{row.wanted?.toLocaleString("en-US") ?? ""}</td>
                            <td class="number" data-label="Sold in 24 hours">{@render sales(row)}</td>
                            <td class="number" data-label="Highest bid">
                                {#if row.bid !== null}
                                    {@const top = bids[row.hash] ? getTopCopies(bids[row.hash]!) : null}
                                    {@render packPrice(row.bid)}
                                    {#if top !== null}
                                        <div class="note top extra">{top.toLocaleString("en-US")} wanted at this price</div>
                                    {/if}
                                    {@render age("Bid", row.bidAt)}
                                {/if}
                                {@render otherOrders(row)}
                                {@render myOrder(row)}
                            </td>
                            <td class="number" data-label="Usual price">
                                {#if row.usualPrice !== null}
                                    {@render packPrice(row.usualPrice)}
                                    {@render trend(row)}
                                    {@render age("Sales", row.salesAt)}
                                {/if}
                            </td>
                            {@const flip = getFlip(row)}
                            {@const isFlipStale = isProfitStale(row, flip.way === "listing" ? "buyProfit" : "flipProfit")}
                            <td class="number detail" data-label="You receive">
                                {@render packPrice(flip.received)}
                                {#if flip.cheaper !== null}
                                    <div class="note under extra">Counted at the {flip.way === "listing" ? "next" : "lowest"} listing, {formatPackPrice(flip.cheaper / 100, currency)}</div>
                                {/if}
                            </td>
                            <td class="number" data-label="Profit" class:profit={(flip.profit ?? 0) > 0 && !isFlipStale} class:stale={flip.profit !== null && isFlipStale}>
                                {#if flip.profit !== null}
                                    {formatProfit(flip.profit, currency)}
                                {:else}
                                    <span class="note">{getFlipNote(row)}</span>
                                {/if}
                                <!-- A row without a bid amount has no age under its bid, what's for sale and wanted is as old -->
                                {#if row.bid === null && (row.status === "checked" || row.status === "no-bids")}
                                    {@render age("Bid", row.bidAt)}
                                {:else if hasPriceOnly(row)}
                                    {@render age("Price", row.listingAt)}
                                {/if}
                                {@render under(row)}
                            </td>
                        {:else if view === "open"}
                            <td class="number" data-label="Pack cost">
                                {@render packPrice(row.openCost)}
                                {#if row.openCost !== null}
                                    <div class="note">{row.isBought ? "to buy" : `${row.gems.toLocaleString("en-US")} gems ${GemLabels[basis].craft}`}</div>
                                    {#if row.isBought}
                                        {@render age(row.isListingFromBid ? "Bid" : "Price", row.listingAt)}
                                    {/if}
                                {/if}
                            </td>
                            <td class="number" data-label="3 average cards">
                                {#if row.cards}
                                    {@render packPrice(row.openReceived)}
                                    {#if row.oneCard}
                                        <div class="note">{getOneCardNote(row.oneCard, getSetSize(row), formatAmount)}</div>
                                    {/if}
                                    <div class="note extra">Listed from {formatAmount(row.cards.low)} to {formatAmount(row.cards.high)}</div>
                                    {#if row.cards.listed < getSetSize(row)}
                                        <div class="note">{row.cards.listed} of {getSetSize(row)} cards for sale</div>
                                    {/if}
                                    {#if row.cards.unchecked.length > 0}
                                        <div class="note">{row.cards.unchecked.length} {row.cards.unchecked.length === 1 ? "price" : "prices"} not checked</div>
                                    {/if}
                                    {#if row.cards.lowered > 0}
                                        <div class="note extra">{row.cards.lowered} overpriced, counted for less</div>
                                    {/if}
                                    {#if row.cards.thin > 0}
                                        <div class="note thin extra">
                                            {row.cards.thin} of {row.cards.listed} {row.cards.listed === 1 ? "card has" : "cards have"} {FewListings} or fewer for sale
                                        </div>
                                    {/if}
                                    {@render age("Cards", row.cardsAt)}
                                    {@render age("Card sales", row.cardSalesAt)}
                                {/if}
                            </td>
                            <td class="number" data-label="Bid up to" class:detail={!row.canBidToOpen && !orders.has(row.hash) && !getOlderOrder(row)} class:profit={row.canBidToOpen && !isDue(row, "cards") && !isDue(row, "bid")}>
                                {#if row.openBidLimit !== null || row.openBidMost !== null}
                                    {@const hasOldCards = isOld(row.cardsAt, now)}
                                    {@const isMissing = row.openBid === null && notFound.has(row.hash)}
                                    {#if row.openBidLimit !== null}
                                        {@render packPrice(row.openBidLimit)}
                                    {/if}
                                    {@const hasOrder = orders.has(row.hash) || getOlderOrder(row) !== undefined}
                                    <div class="note">
                                        {isMissing ? "No market page with this name" : row.openBid === null ? "Bid not loaded" : row.openBid > 0 ? `Highest bid ${formatPackPrice(row.openBid / 100, currency)}` : "No bids"}
                                    </div>
                                    {#if row.openBid !== null}
                                        {@render age("Bid", row.bidAt)}
                                    {/if}
                                    {#if row.soldRecently !== null}
                                        <div class="note">{row.soldRecently.toLocaleString("en-US")} sold in 30 days</div>
                                        {@render age("Sales", row.salesAt)}
                                    {:else if row.sold !== null}
                                        <div class="note">{row.sold.toLocaleString("en-US")} sold in 24 hours</div>
                                    {/if}
                                    {@render otherOrders(row)}
                                    {@render myOrder(row)}
                                    {#if !hasOrder && row.canBidToOpen}
                                        {@const smart = formatSmartBid(getSmartBid(bids[row.hash]!, getRate(row.hash)), formatPackPrice((row.openBid ?? 0) / 100, currency), currency)}
                                        <div class="bid-buttons">
                                            <button type="button" class="btn_blue_steamui btn_medium" disabled={bidding !== null || hasOldCards}
                                                    title="Opens Steam's order page with this bid"
                                                    onclick={() => bidToOpen(row, "smart")}>
                                                <span>Smart bid</span>
                                            </button>
                                        </div>
                                        {#if !hasOldCards && smart}
                                            <div class="note bid-note">{smart}</div>
                                        {/if}
                                        <div class="bid-buttons extra">
                                            {#each ["lowest", "above"] as const as type (type)}
                                                <button type="button" class="btn_grey_grey btn_small_thin" disabled={bidding !== null || hasOldCards}
                                                        title="Opens Steam's order page with this bid"
                                                        onclick={() => bidToOpen(row, type)}>
                                                    <span>{type === "above" ? "Bid Lowest+" : "Bid Lowest"}</span>
                                                </button>
                                            {/each}
                                        </div>
                                        {#if !hasOldCards && row.bidAt !== null && row.bidAt <= now - OrderAge}
                                            <div class="note bid-note">Sends 1 request.</div>
                                        {/if}
                                    {/if}
                                    {#if !hasOrder && row.canBidToOpen && hasOldCards}
                                        <div class="bid-buttons">
                                            <button type="button" class="btn_grey_grey btn_small_thin" disabled={bidding !== null || isLoading}
                                                    onclick={() => loadCardsOf(row)}>
                                                <span>Load cards (1 request)</span>
                                            </button>
                                        </div>
                                    {/if}
                                    {#if !isMissing && !row.canBidToOpen && (row.openBid === null || isDue(row, "bid"))}
                                        <div class="bid-buttons">
                                            <button type="button" class="btn_grey_grey btn_small_thin" disabled={bidding !== null}
                                                    onclick={() => loadBid(row)}>
                                                <span>Load bid ({row.needsStatus ? "2 requests" : "1 or 2 requests"})</span>
                                            </button>
                                        </div>
                                    {/if}
                                    {#if bidding === row.appid}
                                        <div class="note" role="status">Loading {hasOldCards && !hasOrder && row.canBidToOpen ? "the cards" : "the current bid"}</div>
                                    {:else if bidNote?.appid === row.appid}
                                        <div class="note bid-note" role={bidNote.isError ? "alert" : "status"}>{bidNote.text}</div>
                                    {/if}
                                {/if}
                            </td>
                            <td class="number" data-label="Profit" class:profit={(row.openProfit ?? 0) > 0 && !isProfitStale(row, "openProfit")} class:stale={row.openProfit !== null && isProfitStale(row, "openProfit")}>
                                {#if row.openProfit !== null}
                                    {formatProfit(row.openProfit, currency)}
                                    {#if row.oneCard && row.openCost !== null}
                                        <div class="note">{formatProfit(row.oneCard.received - row.openCost, currency)} on average with that card</div>
                                    {/if}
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
                            {@const bidProfit = getBidProfit(row)}
                            <td class="number detail" data-label="Gems">{row.gems.toLocaleString("en-US")}</td>
                            <td class="number" data-label={GemLabels[basis].cost}>{@render packPrice(row.cost)}</td>
                            <td class="number detail" data-label="For sale">{@render forSale(row)}</td>
                            <td class="number detail" data-label="Wanted">{row.wanted?.toLocaleString("en-US") ?? ""}</td>
                            <td class="number" data-label="Sold in 24 hours">{@render sales(row)}</td>
                            <td class="number detail" data-label="You receive">{@render packPrice(getBidReceived(row))}</td>
                            <td class="number" data-label={GemLabels[basis].profit} class:profit={(bidProfit ?? 0) > 0 && !isProfitStale(row, "profit")} class:stale={bidProfit !== null && isProfitStale(row, "profit")}>
                                {#if bidProfit !== null}
                                    {formatProfit(bidProfit, currency)}
                                {:else if row.status === "unchecked"}
                                    <span class="note">Bids not loaded</span>
                                {:else if row.status === "no-profit"}
                                    <span class="note">No profit</span>
                                {:else if row.status === "no-bids"}
                                    <span class="note">No bids</span>
                                {:else if row.status === "closed"}
                                    <span class="note">Can't be sold</span>
                                {:else if row.status === "not-found"}
                                    <span class="note" title="Steam has no market page with this name. The game may have been renamed.">Not found</span>
                                {/if}
                                {#if row.status === "checked" || row.status === "no-bids"}
                                    {@render age("Bid", row.bidAt)}
                                {:else if hasPriceOnly(row)}
                                    {@render age("Price", row.listingAt)}
                                {/if}
                                {@render ownBid(row)}
                                {@render copies(row)}
                            </td>
                            <td class="number" data-label="Profit if listed" class:profit={(row.listProfit ?? 0) > 0 && !isProfitStale(row, "listProfit")} class:stale={row.listProfit !== null && isProfitStale(row, "listProfit")}>
                                {#if row.listProfit !== null && row.listPrice !== null}
                                    {formatProfit(row.listProfit, currency)}
                                    <div class="note">at {new Price(row.listPrice / 100, currency).toString()}</div>
                                    <div class="note">{formatPerCard(row.listPrice / 100, currency)}</div>
                                    {@render trend(row)}
                                    {@render age("Sales", row.salesAt)}
                                {:else if getListNote(row, false)}
                                    <span class="note">{getListNote(row, false)}</span>
                                {/if}
                            </td>
                        {/if}
                        <td class="toggle">
                            <button type="button" class="btn_grey_grey btn_small_thin" aria-expanded={isExpanded} aria-label="{isExpanded ? "Less" : "More"} about {row.name}"
                                    onclick={() => toggle(row.appid)}><span>{isExpanded ? "Less" : "More"}</span></button>
                        </td>
                    </tr>
                {:else}
                    <tr>
                        <td colspan={columns.length + 1}>
                            {#if packs.length === 0}
                                {getAccountLabel(accounts.find(({steamId}) => steamId === account) ?? accounts[0]!)} has no packs to craft. Pick another account.
                            {:else if search.trim()}
                                No games match. Clear the search{ticked ? ` or untick ${ticked}` : ""}.
                            {:else if isWeeklyOnly && rows.some(row => (!profitableOnly || isProfitable(row, false)) && (!isBeforeOnly || getEarlierProfits(row) > 0))}
                                {step ? `No pack that sells weekly found yet. Load ${step} next.` : "None of these packs sells weekly. Untick Sells weekly."}
                            {:else if isBeforeOnly && profitableOnly}
                                No pack has a profit now and had one before. Untick one of the two.
                            {:else if isBeforeOnly}
                                No pack had a profit before. Untick Had a profit before.
                            {:else if step}
                                No profit found yet. Load {step} next.
                            {:else}
                                No pack makes a profit now.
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

    .intro {
        margin-bottom: 4px;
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

    .settings {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(240px, 100%), 1fr));
        align-items: start;
        gap: 8px 16px;
        max-width: 860px;
        margin: 8px 0 12px;

        & label {
            display: grid;
            gap: 4px;
            min-width: 0;
            color: #acb2b8;
        }

        & select {
            width: 100%;
            padding: 6px 8px;
            border: 1px solid #000000;
            border-radius: 3px;
            background: #1b1d22;
            color: #dfe3e6;
            font: inherit;
        }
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

    .not-mine {
        margin: 4px 0;
        color: #ffffff;
    }

    .not-mine button {
        margin-top: 6px;
    }

    .sort-by {
        display: none;
    }

    tr:not(.expanded) .extra {
        display: none;
    }

    .toggle {
        text-align: right;
        vertical-align: middle;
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

    .note, .stale {
        color: #acb2b8;
    }

    .profit {
        color: #a4d007;
    }

    p.note, .seen {
        margin: 0 0 12px;
    }

    /* Whole sentences in a column of numbers, they'd make it as wide as the sentence */
    .thin, .copies, .under, .bid-note, .own, .top {
        white-space: normal;
    }

    @media (min-width: 950px) {
        .thin, .copies, .under, .bid-note, .own {
            min-width: 170px;
            max-width: 240px;
            margin-left: auto;
        }
    }

    /* On a phone the app shows a row as a grid of three narrow parts, this takes two of them */
    @media (max-width: 949px) {
        td:has(.copies, .under, .bid-buttons, .bid-note, .own) {
            grid-column: span 2;
        }
    }

    .bid-buttons button {
        margin-top: 4px;
    }

    .bid-buttons button + button {
        margin-left: 4px;
    }

    .order {
        color: #a4d007;
    }

    .more {
        display: block;
        margin: 12px auto 0;
    }
</style>
