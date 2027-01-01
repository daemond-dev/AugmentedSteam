import type {BoosterData} from "@Content/Features/Community/BoosterCreator/FShowGemsCost";
import getCardAverage, {FewListings, type CardAverage} from "@Content/Features/Community/BoosterCreator/cardAverage";
import {getBidPrice, getStep, isBidOutdated} from "@Content/Modules/Market/bidPrice";
import type {PricedCard} from "@Content/Modules/Market/CardValues";
import type {CraftAccount} from "@Content/Modules/Market/CraftablePacks";
import {CardsPerBooster, GemsPerSet} from "@Content/Modules/Market/GemCosts";
import type {PackPrice} from "@Content/Modules/Market/ItemPrices";
import type {OwnListing, OwnOrder} from "@Content/Modules/Market/OwnAccounts";
import type {PriceStep, TMarketBid} from "@Content/Modules/Market/MarketBids";
import {isSellingLess, MinSales, type RecentSales} from "@Content/Modules/Market/SoldCounts";
import {isBidProfit, isCraftProfit, isFlipProfit, type PackCheck, type PackChecks} from "@Content/Modules/Market/PackResults";
import {getGemsCost, getHighRatio, getNextListing, getPackProfit, getReceived, getResaleProfit, getSackPrice, type GemBasis} from "@Content/Modules/Market/profit";

/** Sent to the window when prices were loaded, the list and the picked pack show the same ones */
export const PacksChanged = "as_packsChanged";

export interface PackAccount {
    steamId: string,
    name: string, // can be empty
    availableAt: string|null,
    readyAt?: number|null // see Pack
}

export interface Pack {
    appid: number,
    name: string,
    gems: number,
    availableAt: string|null, // Steam's text when it was crafted in the last 24 hours. Null when it can be crafted.
    readyAt?: number|null, // when it can be crafted again, or could since when that's in the past
    isMine: boolean, // the account that's signed in can craft it
    others: PackAccount[] // the user's other accounts that can
}

export interface PackRow extends Pack {
    hash: string,
    cost: number|null, // this and the ones below are in hundredths
    received: number|null, // from the highest bid
    profit: number|null,
    listPrice: number|null, // what buyers would pay if it was put up for sale, not known without its sales
    listLimit: number|null, // received from the lowest listing, it can only be less. Infinity when nobody sells it.
    listProfit: number|null,
    bid: number|null, // the highest one, somebody who bids the same is next in line
    listReceived: number|null, // from the usual price
    flipProfit: number|null, // bought at the highest bid and put up for sale
    openCost: number|null, // the cheaper one of crafting and buying
    isBought: boolean, // that's buying
    listingAt: number|null, // when the lowest listing was loaded, null for one that was just loaded or isn't there
    isListingFromBid: boolean, // it came with the bid, a search for prices is the other source
    hasCards: boolean, // loaded, there can still be none for sale
    cards: CardAverage|null,
    cardsToCheck: string[], // their sales can make the difference between a profit and a loss
    openReceived: number|null, // from three average cards
    openProfit: number|null,
    isListed: boolean,
    forSale: number|null, // copies, this and the ones below are null when they aren't loaded
    wanted: number|null,
    sold: number|null, // in 24 hours
    soldRecently: number|null, // in 30 days
    soldLong: number|null, // in 90 days
    needsStatus: boolean, // nobody sells it, that can mean Steam doesn't allow it anymore
    potential: number, // profit if the highest bid was as high as the lowest listing, it can't be higher
    outdatedBidAt: number|null, // when a bid was loaded that can't be right anymore, the row goes without it
    bidAt: number|null, // when the bid was loaded, this and the next three are null for what was just loaded or isn't there
    priceAt: number|null,
    cardsAt: number|null,
    salesAt: number|null,
    trend: number|null, // median price of 30 days divided by the one of 90 days, this and the next three come with the sales
    sellingDays: number|null, // with a sale, of the last 30
    longestGap: number|null, // days between two sales, in 90 days
    lastSaleAt: number|null,
    stockDays: number|null, // how long the copies for sale last at the sales of 30 days. They can be listed at any price, so it only gives an idea.
    pastChecks: number, // on how many days its bid was loaded before, at most the last five
    pastProfits: number, // how many of those had a profit from crafting it
    pastBidProfits: number, // and how many of those from selling to the highest bid, the others only if listed
    pastFlips: number, // and from buying it at the highest bid
    lastCheck: PackCheck|null,
    openBid: number|null, // the highest bid when it's loaded, 0 for none. Null when it isn't.
    openBidLimit: number|null, // the most a buy order can pay and still leave something after three average cards are sold
    canBidToOpen: boolean, // a bid one step over the highest is within that
    crafters: number, // accounts that can craft it today
    bidSteps: PriceStep[]|null, // what's wanted at the best prices, without the user's own buy orders. Null when it isn't known.
    ownOrders: OwnOrder[], // buy orders of the user's accounts that can be in the saved bids, at any price
    wantedByOthers: number|null, // copies without those
    ownBids: OwnOrder[], // buy orders of the user's accounts at the highest bid, it's likely one of them. Nobody can sell to themselves, and between accounts it only costs fees.
    otherBid: number|null, // the best one that isn't the user's. 0 for none, null when it isn't known.
    otherProfit: number|null, // from selling to that one
    ownListings: OwnListing[], // what the user's accounts have for sale already
    topCopies: number|null, // how many the highest bid wants, this and the next two without the user's own orders
    profitForAll: number|null, // every account crafts one and sells it to the bids, each copy to the best bid that's left. Null when the bids aren't known that far.
    nextBid: number|null, // the bid the second copy sells to when it's a lower one
    usualPrice: number|null, // what the next buyer should pay going by past sales, whatever it's listed for
    listing: number|null, // the lowest one
    buyProfit: number|null, // bought at the lowest listing and sold at the usual price, or at the next listing if that's lower. Null when that one isn't known.
    nextListing: number|null, // what's left after buying one, only when it's under the usual price
    isCheap: boolean, // listed far enough under the usual price, but the next listing isn't known
    canBuyToSell: boolean, // the next listing leaves room for a profit, the sales say whether people pay that much
    listingCopies: number|null, // for sale at the lowest listing
    isSellingLess: boolean, // than in the two months before, so the usual price can take a while to get
    fewListed: boolean, // one or two copies for sale, their price says little
    listingRatio: number|null, // the lowest listing divided by the usual price, only when it's far above it
    status: "unknown"|"unchecked"|"checked"|"no-bids"|"no-profit"|"not-found"|"closed"
}

const Order: Record<PackRow["status"], number> = {
    "checked": 0,
    "unchecked": 1,
    "unknown": 2,
    "no-profit": 3,
    "no-bids": 4,
    "not-found": 5,
    "closed": 6
};

export interface PackData {
    prices: Map<number, PackPrice>,
    bids: Record<string, TMarketBid & {loadedAt?: number}>, // without the time for one that was just loaded
    sold: Record<string, number>,
    recent: Record<string, RecentSales>,
    cards: Map<number, PricedCard[]>,
    notFound: ReadonlySet<string>, // market hashes
    isOpen: Record<string, boolean>, // false when it can no longer be bought or sold
    games: ReadonlyMap<number, boolean>, // the same for all items of a game
    sack: TMarketBid|null,
    cardTimes?: ReadonlyMap<number, number>, // when a game's cards were loaded
    results?: PackChecks,
    ownOrders?: ReadonlyMap<string, OwnOrder[]>, // this and the next one by market hash
    ownListings?: ReadonlyMap<string, OwnListing[]>,
    gemBasis?: GemBasis // which price of the sack the gems are counted at, its lowest listing when missing
}

/**
 * What a number of copies brings when each one is sold to the best bid that's left.
 * Null when the saved bids don't reach that far, only the first few prices are kept.
 */
export function getReceivedFor(steps: PriceStep[], copies: number): number|null {
    let left = copies;
    let total = 0;
    for (const [price, wanted] of steps) {
        const sold = Math.min(left, wanted);
        total += sold * getReceived(price);
        left -= sold;
        if (left === 0) {
            return total;
        }
    }
    return null;
}

/**
 * The prices people bid without the user's own orders, those are somewhere in the counts.
 * Only as far as the steps are known. An answer without steps still says enough when it has as many copies as the user ordered.
 */
function getOtherSteps({amount, wanted, bidSteps}: TMarketBid, own: OwnOrder[]): PriceStep[]|null {
    const ordered = (price: number) => own.reduce((sum, order) => sum + (order.price === price ? order.quantity : 0), 0);
    if (bidSteps) {
        return bidSteps
            .map(([price, copies]): PriceStep => [price, copies - ordered(price)])
            .filter(([, copies]) => copies > 0);
    }
    return wanted !== undefined && amount > 0 && ordered(amount) >= wanted ? [] : null;
}

/** Steam puts the names on the page as HTML */
function decode(name: string): string {
    return name.includes("&")
        ? new DOMParser().parseFromString(name, "text/html").body.textContent ?? name
        : name;
}

export function getPacks(data: BoosterData): Pack[] {
    return Object.values(data)
        .map(({appid, name, price, unavailable, available_at_time}) => (
            {appid: Number(appid), name: decode(name), gems: Number(price), availableAt: unavailable ? available_at_time ?? "" : null, isMine: true, others: []}
        ))
        .filter(({gems}) => gems > 0);
}

/**
 * One list, a game that several accounts have is only there once.
 * A pack of another account can be crafted again when its time has passed. The own ones are what Steam's form on the page says.
 */
export function mergePacks(own: Pack[], accounts: CraftAccount[], now: number): Pack[] {
    const packs = new Map(own.map(pack => [pack.appid, pack]));
    for (const {steamId, name, packs: theirs} of accounts) {
        for (const {availableAt: text, readyAt, ...pack} of theirs) {
            const availableAt = readyAt && readyAt <= now ? null : text;
            const known = packs.get(pack.appid) ?? {...pack, availableAt: null, isMine: false, others: []};
            packs.set(pack.appid, {...known, others: [...known.others, {steamId, name, availableAt, readyAt}]});
        }
    }
    return Array.from(packs.values());
}

/** Wrong for renamed games, the pack keeps the old name */
export function getPackHash({appid, name}: Pack): string {
    return `${appid}-${name} Booster Pack`;
}

/** A search when the pack isn't known by this name */
export function getMarketUrl(appid: number, hash: string, isMissing: boolean): string {
    return isMissing
        ? `https://steamcommunity.com/market/search?category_item_class=item_class_5&category_Game=app_${appid}&appid=753`
        : `https://steamcommunity.com/market/listings/753/${encodeURIComponent(hash)}`;
}

/** Steam sends this on to the badge page of whoever is signed in */
export function getBadgeUrl(appid: number): string {
    return `https://steamcommunity.com/my/gamecards/${appid}`;
}

/** undefined when it isn't known. An open game doesn't say it about its pack. */
export function isPackOpen(appid: number, hash: string, {isOpen, games}: Pick<PackData, "isOpen"|"games">): boolean|undefined {
    return isOpen[hash] ?? (games.get(appid) === false ? false : undefined);
}

function getRow(pack: Pack, {prices, bids, sold, recent, cards, notFound, isOpen, games, sack, cardTimes, results, ownOrders, ownListings, gemBasis = "listing"}: PackData): PackRow {
    const price = prices.get(pack.appid);
    const checks = results?.[pack.appid] ?? [];
    const hash = price?.hash ?? getPackHash(pack);
    const canBeSold = isPackOpen(pack.appid, hash, {isOpen, games});
    const savedBid = bids[hash];
    const keptBid = !sack || savedBid?.currency === sack.currency ? savedBid : undefined;
    // The bid is usually newer, the last copy could have been sold since the prices were loaded.
    // Both are kept for a day, so a price can also be the newer one. Then it says what's for sale.
    const isPriceNewer = keptBid !== undefined && price !== undefined && (price.loadedAt ?? 0) > (keptBid.loadedAt ?? Infinity);
    const isOutdated = isPriceNewer && isBidOutdated(keptBid, price);
    const bid = isOutdated ? undefined : keptBid;
    const row: PackRow = {
        ...pack, hash, cost: null, received: null, profit: null, listPrice: null, listLimit: null, listProfit: null, bid: null, listReceived: null,
        flipProfit: null, openCost: null, isBought: false, listingAt: null, isListingFromBid: false, hasCards: cards.has(pack.appid), cards: null, cardsToCheck: [], openReceived: null, openProfit: null, isListed: false, potential: 0, status: "unknown",
        forSale: null,
        wanted: bid?.wanted ?? null,
        sold: sold[hash] ?? null,
        soldRecently: recent[hash]?.count ?? null,
        soldLong: recent[hash]?.longCount ?? null,
        needsStatus: false,
        outdatedBidAt: isOutdated ? keptBid.loadedAt ?? null : null,
        bidAt: bid?.loadedAt ?? null,
        priceAt: price?.loadedAt ?? null,
        cardsAt: cardTimes?.get(pack.appid) ?? null,
        salesAt: recent[hash]?.loadedAt ?? null,
        trend: recent[hash]?.trend ?? null,
        sellingDays: recent[hash]?.sellingDays ?? null,
        longestGap: recent[hash]?.longestGap ?? null,
        lastSaleAt: recent[hash]?.lastSaleAt ?? null,
        stockDays: null,
        pastChecks: checks.length,
        pastProfits: checks.filter(isCraftProfit).length,
        pastBidProfits: checks.filter(isBidProfit).length,
        pastFlips: checks.filter(isFlipProfit).length,
        lastCheck: checks[checks.length - 1] ?? null,
        openBid: null, openBidLimit: null, canBidToOpen: false,
        crafters: Number(pack.isMine && pack.availableAt === null) + pack.others.filter(({availableAt}) => availableAt === null).length,
        bidSteps: null, ownOrders: [], wantedByOthers: null, ownBids: [], otherBid: null, otherProfit: null, ownListings: ownListings?.get(hash) ?? [],
        topCopies: null, profitForAll: null, nextBid: null,
        usualPrice: null, listing: null, buyProfit: null, nextListing: null, isCheap: false, canBuyToSell: false, listingCopies: null, isSellingLess: false, fewListed: false, listingRatio: null
    };

    const lister = isPriceNewer ? undefined : bid;
    row.forSale = (isPriceNewer ? price.forSale : bid?.forSale ?? price?.forSale) ?? null;
    if (row.forSale !== null && row.soldRecently) {
        row.stockDays = Math.round(row.forSale * 30 / row.soldRecently);
    }
    const isListed = lister ? lister.lowestListing > 0 : typeof price?.value === "number";
    row.isListed = isListed;
    const isUnlisted = !isListed && (bid !== undefined || price?.value === null);
    if (!isListed && canBeSold === false) {
        row.wanted = null; // Steam keeps the old bids
        row.status = "closed";
        return row;
    }
    const isUnsure = isUnlisted && !canBeSold;
    if (isUnsure) {
        row.wanted = null;
    }
    const sackPrice = sack ? getSackPrice(sack, gemBasis) : null;
    if (!sack || sackPrice === null) {
        return row;
    }
    row.cost = getGemsCost(pack.gems, sackPrice);

    // A cheaper copy sells first. Anybody can ask for a high price, so a listing alone says nothing about what people pay.
    const listing = !isListed ? 0 : lister ? lister.lowestListing : Math.round((price?.value ?? 0) * 100);
    const expected = recent[hash]?.expected ?? null;
    // One or two sellers can ask anything. It's a note next to the sales, a small market can still be a good one.
    row.fewListed = row.forSale !== null && row.forSale > 0 && row.forSale <= FewListings;
    if ((recent[hash]?.longCount ?? 0) >= MinSales) {
        row.listingRatio = getHighRatio(listing, recent[hash]?.usual ?? recent[hash]?.median ?? null);
    }
    // Whoever buys one copy sells it against the ones that stay for sale, and a cheaper copy sells first
    const next = listing > 0 && !isUnsure
        ? getNextListing({lowestListing: listing, forSale: row.forSale ?? undefined, listingSteps: lister?.listingSteps})
        : null;
    row.canBuyToSell = next !== null && (next === Infinity || getReceived(next) > listing);
    // The usual price is already the lowest of what people paid lately, so a falling price doesn't look cheap
    if (listing > 0 && expected !== null && !isUnsure) {
        row.usualPrice = expected;
        row.listing = listing;
        if (next !== null) {
            row.buyProfit = getResaleProfit(listing, expected, next);
            row.nextListing = next < expected ? next : null;
        } else {
            row.isCheap = getReceived(expected) > listing;
        }
        row.listingCopies = lister?.listingSteps?.[0]?.[0] === listing ? lister.listingSteps[0][1] : null;
        row.isSellingLess = isSellingLess(recent[hash]!);
    }
    if ((isListed || isUnlisted) && !isUnsure) {
        row.listLimit = listing > 0 ? getReceived(listing) : Infinity;
    }
    if (expected !== null && !isUnsure) {
        row.listPrice = listing > 0 ? Math.min(listing, expected) : expected;
        row.listReceived = getReceived(row.listPrice);
        row.listProfit = row.listReceived - row.cost;
    }

    if (bid && bid.amount > 0 && !isUnsure) {
        row.bid = bid.amount;
        if (row.listReceived !== null) {
            row.flipProfit = row.listReceived - bid.amount;
        }
    }

    row.isBought = listing > 0 && listing < row.cost;
    if (listing > 0) {
        row.isListingFromBid = lister !== undefined;
        row.listingAt = (lister ? lister.loadedAt : price?.loadedAt) ?? null;
    }
    row.openCost = row.isBought ? listing : row.cost;
    row.cards = getCardAverage(cards.get(pack.appid) ?? [], recent);
    if (row.cards) {
        row.openReceived = Math.round(row.cards.average * CardsPerBooster);
        row.openProfit = row.openReceived - row.openCost;
        if (Math.round(row.cards.highest * CardsPerBooster) > row.openCost) {
            row.cardsToCheck = row.cards.unchecked;
        }
        // A buy order is a third way to a pack. One step under what the cards bring, so that something is left.
        const step = getStep(sack.currency);
        const limit = Math.floor(row.cards.average * CardsPerBooster / step) * step - step;
        if (limit >= getBidPrice({...sack, amount: 0}, "lowest")) { // Steam takes no orders under that
            row.openBidLimit = limit;
        }
    }
    if (bid && !isUnsure) {
        row.openBid = bid.amount;
        row.canBidToOpen = row.openBidLimit !== null && getBidPrice(bid, "above") <= row.openBidLimit;
        if (row.canBidToOpen && row.cards) {
            row.cardsToCheck = row.cards.unchecked; // the limit rests on their listings, also when crafting and buying can't pay
        }
    }

    if (isUnlisted && notFound.has(hash)) {
        row.status = "not-found";
    } else if (isUnsure) {
        row.needsStatus = true;
        row.status = "unchecked";
    } else if (bid) {
        row.profit = getPackProfit(pack.gems, bid, sack, gemBasis);
        if (row.profit !== null) {
            row.received = getReceived(bid.amount);
            // The highest bid often wants one copy. The second account's pack sells to the next one.
            // An order that was placed after the bids were loaded isn't one of them.
            const own = (ownOrders?.get(hash) ?? []).filter(({currency, placedAt}) =>
                currency === bid.currency && (placedAt ?? 0) <= (bid.loadedAt ?? Infinity));
            const ordered = own.reduce((sum, {quantity}) => sum + quantity, 0);
            row.ownOrders = own;
            row.wantedByOthers = bid.wanted === undefined ? null : Math.max(0, bid.wanted - ordered);
            row.ownBids = own.filter(({price}) => price === bid.amount);
            row.bidSteps = getOtherSteps(bid, own);
            row.otherBid = row.ownBids.length === 0 ? bid.amount
                : row.bidSteps?.[0]?.[0] ?? (row.bidSteps && (bid.wanted ?? 0) <= ordered ? 0 : null);
            row.otherProfit = row.otherBid ? getPackProfit(pack.gems, {...bid, amount: row.otherBid}, sack, gemBasis) : null;
            const steps = row.bidSteps;
            if (steps?.[0]?.[0] === bid.amount) {
                row.topCopies = steps[0][1];
                if (row.crafters > 1) {
                    const total = getReceivedFor(steps, row.crafters);
                    row.profitForAll = total === null ? null : total - row.crafters * row.cost;
                    row.nextBid = row.topCopies < row.crafters ? steps[1]?.[0] ?? null : null;
                }
            }
        }
        row.status = row.profit === null ? "no-bids" : "checked";
    } else if (price?.value === null) {
        row.potential = Infinity; // the highest bid can be anything when there are no listings
        row.status = "unchecked";
    } else if (price) {
        row.potential = getReceived(Math.round(price.value * 100)) - row.cost;
        row.status = row.potential > 0 ? "unchecked" : "no-profit";
    }
    return row;
}

/** From selling to the highest bid. One of the user's own accounts isn't a buyer, so then it's from the best bid of somebody else. */
export function getBidProfit({profit, otherProfit, ownBids}: PackRow): number|null {
    return ownBids.length > 0 ? otherProfit : profit;
}

/** Sales are only worth a request when the pack could make a profit, or when its price isn't known without them */
export function needsSales(row: PackRow, isFlipping: boolean): boolean {
    const {status, soldRecently, profit} = row;
    return soldRecently === null && (status === "checked" || status === "no-bids")
        && ((profit ?? 0) > 0 || canProfit(row, false) || (isFlipping && (canProfit(row, true) || row.canBuyToSell)));
}

/** Whether putting it up for sale could make a profit, at the lowest listing */
function canProfit({listLimit, cost, bid}: PackRow, isFlipping: boolean): boolean {
    const paid = isFlipping ? bid : cost;
    return listLimit !== null && paid !== null && listLimit > paid;
}

/** Why there's no profit from putting it up for sale */
export function getListNote(row: PackRow, isFlipping: boolean): string {
    if (row.listLimit === null) {
        return "";
    }
    if (!canProfit(row, isFlipping) && !(isFlipping && row.canBuyToSell)) {
        return "No profit";
    }
    if (row.soldLong === null) {
        return "Sales not loaded";
    }
    if (row.soldLong < MinSales) {
        return `${row.soldLong > 0 ? `Only ${row.soldLong}` : "None"} sold in 90 days`;
    }
    return "Currency of the sales unknown";
}

/**
 * The packs whose bid is older than an hour, in the order to load them again:
 * first the ones that made a profit at their last check or often before, the oldest of those first, then the rest.
 * Stopping early leaves the best rows current.
 */
export function getStaleRows(rows: PackRow[], oldest: number): PackRow[] {
    const isLikely = (row: PackRow) => (row.profit ?? 0) > 0 || (row.listProfit ?? 0) > 0 || row.pastProfits > 0;
    return rows
        .filter(({bidAt, status}) => bidAt !== null && bidAt <= oldest && (status === "checked" || status === "no-bids"))
        .sort((a, b) => Number(isLikely(b)) - Number(isLikely(a)) || a.bidAt! - b.bidAt!);
}

/** Best profit first, then the ones that could still make one. Of those, the ones that made a profit before come first. */
export default function getPackRows(packs: Pack[], data: PackData): PackRow[] {
    return packs
        .map(pack => getRow(pack, data))
        .sort((a, b) => Order[a.status] - Order[b.status]
            || (b.profit ?? 0) - (a.profit ?? 0)
            || b.pastProfits - a.pastProfits
            || (a.potential === b.potential ? 0 : b.potential - a.potential)
            || a.name.localeCompare(b.name));
}

/** Steam charges by the number of cards, so the price says how many there are */
export function getSetSize({gems}: Pack): number {
    return Math.max(1, Math.round(GemsPerSet / gems));
}

export type SortColumn = "name"|"gems"|"cost"|"forSale"|"wanted"|"sold"|"received"|"profit"|"listProfit"
    |"bid"|"listPrice"|"listReceived"|"flipProfit"|"openCost"|"openReceived"|"openBidLimit"|"openProfit";

/** What isn't known goes last in both directions, equal ones keep their order */
export function sortRows(rows: PackRow[], column: SortColumn, isDescending: boolean): PackRow[] {
    const direction = isDescending ? -1 : 1;
    if (column === "sold") {
        // Most packs don't sell every day, and the count of 24 hours is gone sooner than the one of 30 days
        const isUnknown = ({sold, soldRecently}: PackRow) => sold === null && soldRecently === null;
        return [...rows].sort((a, b) => isUnknown(a) || isUnknown(b)
            ? Number(isUnknown(a)) - Number(isUnknown(b))
            : direction * ((a.sold ?? 0) - (b.sold ?? 0) || (a.soldRecently ?? 0) - (b.soldRecently ?? 0)));
    }
    return [...rows].sort((a, b) => {
        const [x, y] = [a[column], b[column]];
        if (x === null || y === null) {
            return Number(x === null) - Number(y === null);
        }
        return direction * (typeof x === "string" ? x.localeCompare(String(y)) : x - Number(y));
    });
}
