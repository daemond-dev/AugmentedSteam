import type {BoosterData} from "@Content/Features/Community/BoosterCreator/FShowGemsCost";
import getCardAverage, {FewListings, getOpenedPack, type CardAverage, type OpenedPack} from "@Content/Features/Community/BoosterCreator/cardAverage";
import {isOld, ListAge, StaleAges} from "@Content/Modules/Market/age";
import {getBidPrice, getCurrent, getStep} from "@Content/Modules/Market/bidPrice";
import type {PricedCard} from "@Content/Modules/Market/CardValues";
import type {CraftAccount} from "@Content/Modules/Market/CraftablePacks";
import {CardsPerBooster, GemsPerSet} from "@Content/Modules/Market/GemCosts";
import type {PackPrice} from "@Content/Modules/Market/ItemPrices";
import {canBeBid, isInBids, type OwnListing, type OwnOrder} from "@Content/Modules/Market/OwnAccounts";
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
    listingAt: number|null, // when the lowest listing was loaded, or that there's none. Null when it was just loaded, or never.
    listingStaleAt: number|null, // when it should be loaded again, null when its time is. The same goes for the ones below.
    isListingFromBid: boolean, // it came with the bid, a search for prices is the other source
    hasCards: boolean, // loaded, there can still be none for sale
    cards: CardAverage|null,
    cardsToCheck: string[], // their sales can make the difference between a profit and a loss
    staleCardSales: string[], // the same for sales that should be loaded again
    cardSalesAt: number|null, // when the oldest sales that count for the cards were loaded
    openReceived: number|null, // from three average cards
    openProfit: number|null,
    oneCard: OpenedPack["oneCard"],
    isListed: boolean,
    forSale: number|null, // copies, this and the ones below are null when they aren't loaded
    wanted: number|null,
    sold: number|null, // in 24 hours
    soldRecently: number|null, // in 30 days
    soldLong: number|null, // in 90 days
    needsStatus: boolean, // nobody sells it, that can mean Steam doesn't allow it anymore
    potential: number, // profit if the highest bid was as high as the lowest listing, it can't be higher
    outdatedBidAt: number|null, // when a bid was loaded that can't be right anymore, the row goes without it
    bidAt: number|null, // when the bid was loaded, the times are null for what was just loaded or isn't there
    bidStaleAt: number|null,
    priceAt: number|null,
    cardsAt: number|null,
    cardsStaleAt: number|null,
    salesAt: number|null,
    salesStaleAt: number|null,
    isSalesStale: boolean,
    priceStep: number, // the smallest difference between two prices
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
    openBidMost: number|null, // that limit if the unchecked cards sell for their listings. Null when nothing is unchecked, or when it's too low for an order.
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
    listing: number|null, // the lowest one, only with that price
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
    bids: Record<string, TMarketBid & {loadedAt?: number, staleAt?: number, listingStaleAt?: number}>, // without the times for one that was just loaded
    sold: Record<string, number>,
    recent: Record<string, RecentSales>,
    cards: Map<number, PricedCard[]>,
    notFound: ReadonlySet<string>, // market hashes
    isOpen: Record<string, boolean>, // false when it can no longer be bought or sold
    games: ReadonlyMap<number, boolean>, // the same for all items of a game
    sack: TMarketBid|null,
    cardTimes?: ReadonlyMap<number, {loadedAt: number, staleAt: number}>, // of a game's cards
    now?: number,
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

/** A buy order is filled in with a limit that comes from these. Once they're stale there's a button for newer ones, so a limit without them can always be fixed. */
function isUsableForOrder({staleAt, loadedAt}: RecentSales, now: number): boolean {
    return staleAt === undefined ? !isOld(loadedAt, now, StaleAges.daily) : staleAt > now;
}

/** undefined when it isn't known. An open game doesn't say it about its pack. */
export function isPackOpen(appid: number, hash: string, {isOpen, games}: Pick<PackData, "isOpen"|"games">): boolean|undefined {
    return isOpen[hash] ?? (games.get(appid) === false ? false : undefined);
}

function getRow(pack: Pack, {prices, bids, sold, recent, cards, notFound, isOpen, games, sack, cardTimes, results, ownOrders, ownListings, gemBasis = "listing", now = Date.now()}: PackData): PackRow {
    const price = prices.get(pack.appid);
    const checks = results?.[pack.appid] ?? [];
    const hash = price?.hash ?? getPackHash(pack);
    const canBeSold = isPackOpen(pack.appid, hash, {isOpen, games});
    const {bid, listing: lowest, outdatedBidAt} = getCurrent(bids[hash], price, sack?.currency ?? null);
    const isStaleSales = (sales: RecentSales|undefined) => (sales?.staleAt ?? Infinity) <= now;
    const row: PackRow = {
        ...pack, hash, cost: null, received: null, profit: null, listPrice: null, listLimit: null, listProfit: null, bid: null, listReceived: null,
        flipProfit: null, openCost: null, isBought: false,
        listingAt: lowest?.loadedAt ?? null,
        listingStaleAt: (lowest?.isFromBid ? bid?.listingStaleAt : price?.staleAt) ?? null,
        isListingFromBid: lowest?.isFromBid ?? false,
        hasCards: cards.has(pack.appid), cards: null, cardsToCheck: [], staleCardSales: [], cardSalesAt: null, openReceived: null, openProfit: null, oneCard: null, isListed: false, potential: 0, status: "unknown",
        forSale: lowest?.forSale ?? null,
        wanted: bid?.wanted ?? null,
        sold: sold[hash] ?? null,
        soldRecently: recent[hash]?.count ?? null,
        soldLong: recent[hash]?.longCount ?? null,
        needsStatus: false,
        outdatedBidAt,
        bidAt: bid?.loadedAt ?? null,
        bidStaleAt: bid?.staleAt ?? null,
        priceAt: price?.loadedAt ?? null,
        cardsAt: cardTimes?.get(pack.appid)?.loadedAt ?? null,
        cardsStaleAt: cardTimes?.get(pack.appid)?.staleAt ?? null,
        salesAt: recent[hash]?.loadedAt ?? null,
        salesStaleAt: recent[hash]?.staleAt ?? null,
        isSalesStale: isStaleSales(recent[hash]),
        priceStep: sack ? getStep(sack.currency) : 1,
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
        openBid: null, openBidLimit: null, openBidMost: null, canBidToOpen: false,
        crafters: Number(pack.isMine && pack.availableAt === null) + pack.others.filter(({availableAt}) => availableAt === null).length,
        bidSteps: null, ownOrders: [], wantedByOthers: null, ownBids: [], otherBid: null, otherProfit: null, ownListings: ownListings?.get(hash) ?? [],
        topCopies: null, profitForAll: null, nextBid: null,
        usualPrice: null, listing: null, buyProfit: null, nextListing: null, isCheap: false, canBuyToSell: false, listingCopies: null, isSellingLess: false, fewListed: false, listingRatio: null
    };

    if (row.forSale !== null && row.soldRecently) {
        row.stockDays = Math.round(row.forSale * 30 / row.soldRecently);
    }
    const isUnlisted = lowest?.price === null;
    const isListed = lowest !== null && !isUnlisted;
    row.isListed = isListed;
    // A closed market stays closed, only something that was for sale lately can say otherwise
    if (canBeSold === false && (!isListed || isOld(lowest.loadedAt, now, ListAge))) {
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
    const listing = lowest?.price ?? 0;
    const listingSteps = lowest?.isFromBid ? bid?.listingSteps : undefined;
    const expected = recent[hash]?.expected ?? null;
    // One or two sellers can ask anything. It's a note next to the sales, a small market can still be a good one.
    row.fewListed = row.forSale !== null && row.forSale > 0 && row.forSale <= FewListings;
    if ((recent[hash]?.longCount ?? 0) >= MinSales) {
        row.listingRatio = getHighRatio(listing, recent[hash]?.usual ?? recent[hash]?.median ?? null);
    }
    // Whoever buys one copy sells it against the ones that stay for sale, and a cheaper copy sells first
    const next = listing > 0 && !isUnsure
        ? getNextListing({lowestListing: listing, forSale: row.forSale ?? undefined, listingSteps})
        : null;
    row.canBuyToSell = next !== null && (next === Infinity || getReceived(next) > listing);
    // The usual price is already the lowest of what people paid lately, so a falling price doesn't look cheap
    if (expected !== null && !isUnsure) {
        row.usualPrice = expected;
    }
    if (listing > 0 && expected !== null && !isUnsure) {
        row.listing = listing;
        if (next !== null) {
            row.buyProfit = getResaleProfit(listing, expected, next);
            row.nextListing = next < expected ? next : null;
        } else {
            row.isCheap = getReceived(expected) > listing;
        }
        row.listingCopies = listingSteps?.[0]?.[0] === listing ? listingSteps[0][1] : null;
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
    row.openCost = row.isBought ? listing : row.cost;
    const pricedCards = cards.get(pack.appid) ?? [];
    row.cards = getCardAverage(pricedCards, recent);
    const forOrder = getCardAverage(pricedCards, recent, sales => isUsableForOrder(sales, now));
    const addCardSales = ({unchecked, checked}: CardAverage) => {
        row.cardsToCheck = unchecked;
        row.staleCardSales = checked.filter(hash => isStaleSales(recent[hash]));
    };
    if (row.cards && forOrder) {
        const times = row.cards.checked.map(hash => recent[hash]?.loadedAt).filter(time => time !== undefined);
        row.cardSalesAt = times.length > 0 ? Math.min(...times) : null;
        const opened = getOpenedPack(row.cards, row.openCost);
        row.openReceived = opened.received;
        row.openProfit = opened.received - row.openCost;
        row.oneCard = opened.oneCard;
        if (Math.round(row.cards.highest * CardsPerBooster) > row.openCost) {
            addCardSales(row.cards);
        }
        // A buy order is a third way to a pack. One step under what the cards bring, so that something is left.
        // By the same rule as opening it, a bid has to pay without the dearest card.
        const step = getStep(sack.currency);
        const getLimit = (average: number) => {
            const limit = Math.floor(average * CardsPerBooster / step) * step - step;
            return limit >= getBidPrice({...sack, amount: 0}, "lowest") ? limit : null; // Steam takes no orders under that
        };
        row.openBidLimit = getLimit(forOrder.dearest?.average ?? forOrder.average);
        row.openBidMost = forOrder.unchecked.length > 0 ? getLimit(forOrder.highestForBid) : null;
    }
    if (bid && !isUnsure) {
        row.openBid = bid.amount;
        const price = getBidPrice(bid, "above");
        row.canBidToOpen = row.openBidLimit !== null && price <= row.openBidLimit;
        // Their sales can put the limit over or under the bid, also when crafting and buying can't pay
        if (row.cards && row.openBidMost !== null && price <= row.openBidMost) {
            addCardSales(row.cards);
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
            const own = (ownOrders?.get(hash) ?? []).filter(order =>
                isInBids(order, bid) && (order.placedAt ?? 0) <= (bid.loadedAt ?? Infinity));
            const ordered = own.reduce((sum, {quantity}) => sum + quantity, 0);
            row.ownOrders = own;
            row.wantedByOthers = bid.wanted === undefined ? null : Math.max(0, bid.wanted - ordered);
            row.ownBids = own.filter(order => canBeBid(order, bid));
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
    } else if (isUnlisted) {
        row.potential = Infinity; // the highest bid can be anything when there are no listings
        row.status = "unchecked";
    } else if (isListed) {
        row.potential = getReceived(listing) - row.cost;
        row.status = row.potential > 0 ? "unchecked" : "no-profit";
    }
    return row;
}

/** From selling to the highest bid. One of the user's own accounts isn't a buyer, so then it's from the best bid of somebody else. */
export function getBidProfit({profit, otherProfit, ownBids}: PackRow): number|null {
    return ownBids.length > 0 ? otherProfit : profit;
}

/** What the one who buys it pays after fees, see getBidProfit */
export function getBidReceived({received, otherBid, ownBids}: PackRow): number|null {
    return ownBids.length === 0 ? received : otherBid ? getReceived(otherBid) : null;
}

/** Bought at the highest bid or at the lowest listing, and put up for sale */
export interface Flip {
    way: "bid"|"listing",
    profit: number|null,
    received: number|null,
    cheaper: number|null // the listing that sells first when it's under the usual price, it's what the profit counts with
}

/** The way that leaves more. The listing can be bought right away, but only counts when that makes a profit. */
export function getFlip({flipProfit, buyProfit, listPrice, listReceived, listing, usualPrice, nextListing}: PackRow): Flip {
    if (buyProfit !== null && buyProfit > Math.max(0, flipProfit ?? 0)) {
        return {way: "listing", profit: buyProfit, received: buyProfit + listing!, cheaper: nextListing};
    }
    return {way: "bid", profit: flipProfit, received: listReceived, cheaper: listPrice !== null && usualPrice !== null && listPrice < usualPrice ? listPrice : null};
}

export type PackView = "craft"|"flip"|"open";

const ThinSteps = 2;
const ThinShare = 10; // one part of this many of the cost

/** A small change of a price takes all of it */
export function isThinProfit(profit: number|null, cost: number|null, priceStep: number): boolean {
    return profit !== null && profit > 0 && (profit <= ThinSteps * priceStep || profit * ThinShare < (cost ?? 0));
}

/** The profits of a view, each with what's paid to get it */
function getProfits(row: PackRow, view: PackView): Array<[profit: number|null, cost: number|null]> {
    const {listProfit, cost, flipProfit, bid, buyProfit, listing, openProfit, openCost} = row;
    switch (view) {
        case "craft": return [[getBidProfit(row), cost], [listProfit, cost]];
        case "flip": return [[flipProfit, bid], [buyProfit, listing]];
        case "open": return [[openProfit, openCost]];
    }
}

/**
 * How much of its time a number has had, it should be loaded again from 1 on. 0 for one that was just loaded or isn't there.
 * It gets half the time when a thin profit comes from it. Not the sales, those move slowly and take the most requests.
 */
export function getOverdue(row: PackRow, source: "bid"|"listing"|"cards"|"sales", view: PackView, now: number): number {
    const [loadedAt, staleAt] = [row[`${source}At`], row[`${source}StaleAt`]];
    if (loadedAt === null || staleAt === null) {
        return 0;
    }
    const isSooner = source !== "sales" && getProfits(row, view).some(([profit, cost]) => isThinProfit(profit, cost, row.priceStep));
    return (now - loadedAt) / ((staleAt - loadedAt) * (isSooner ? 0.5 : 1));
}

/** Sales are only worth a request when the pack could make a profit, or when its price isn't known without them. Stale ones count as missing. */
export function needsSales(row: PackRow, isFlipping: boolean): boolean {
    const {status, soldRecently, isSalesStale, profit} = row;
    return (soldRecently === null || isSalesStale) && (status === "checked" || status === "no-bids")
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
 * The packs whose bid should be loaded again, in the order to do it:
 * first the ones that made a profit at their last check or often before, the most overdue of those first, then the rest.
 * Stopping early leaves the best rows current.
 */
export function getStaleRows(rows: PackRow[], view: PackView, now: number): PackRow[] {
    const isLikely = (row: PackRow) => (row.profit ?? 0) > 0 || (row.listProfit ?? 0) > 0 || row.pastProfits > 0;
    return rows
        .filter(row => (row.status === "checked" || row.status === "no-bids") && getOverdue(row, "bid", view, now) >= 1)
        .sort((a, b) => Number(isLikely(b)) - Number(isLikely(a)) || getOverdue(b, "bid", view, now) - getOverdue(a, "bid", view, now));
}

/**
 * The packs with a bid that's still good, but a profit if listed that comes from a stale listing.
 * One search has the listings of many packs, so they don't need a request each.
 */
export function getStaleListings(rows: PackRow[], view: PackView, now: number): PackRow[] {
    return rows.filter(row => (row.status === "checked" || row.status === "no-bids")
        && (view === "flip" ? row.flipProfit ?? row.buyProfit : row.listProfit) !== null
        && getOverdue(row, "bid", view, now) < 1 && getOverdue(row, "listing", view, now) >= 1);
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
    |"bid"|"usualPrice"|"listReceived"|"flipProfit"|"openCost"|"openReceived"|"openBidLimit"|"openProfit";

/** What the list shows in a column, that isn't always the number of the row itself */
function getShown(row: PackRow, column: SortColumn): string|number|null {
    switch (column) {
        case "profit": return getBidProfit(row);
        case "received": return getBidReceived(row);
        case "flipProfit": return getFlip(row).profit;
        case "listReceived": return getFlip(row).received;
        default: return row[column];
    }
}

/** What isn't known goes last in both directions, equal ones keep their order */
export function sortRows(rows: PackRow[], column: SortColumn, isDescending: boolean): PackRow[] {
    const direction = isDescending ? -1 : 1;
    if (column === "sold") {
        // Most packs don't sell every day, and the count of 24 hours is only shown for an hour
        const isUnknown = ({sold, soldRecently}: PackRow) => sold === null && soldRecently === null;
        return [...rows].sort((a, b) => isUnknown(a) || isUnknown(b)
            ? Number(isUnknown(a)) - Number(isUnknown(b))
            : direction * ((a.sold ?? 0) - (b.sold ?? 0) || (a.soldRecently ?? 0) - (b.soldRecently ?? 0)));
    }
    return [...rows].sort((a, b) => {
        const [x, y] = [getShown(a, column), getShown(b, column)];
        if (x === null || y === null) {
            return Number(x === null) - Number(y === null);
        }
        return direction * (typeof x === "string" ? x.localeCompare(String(y)) : x - Number(y));
    });
}
