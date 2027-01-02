import {type InventoryItem, ItemType} from "@Background/Modules/Inventory/_types";
import {getMiddle, getPaid, isHighPrice, MinToCompare} from "@Content/Features/Community/BoosterCreator/cardAverage";
import {
    countCopies, type Duplicate, getOwnedCards, type ItemGroup
} from "@Content/Features/Community/Inventory/ManageItems/itemList";
import getOldest from "@Content/Features/Community/Inventory/ManageItems/oldest";
import {getReceivedFor} from "@Content/Features/Community/BoosterCreator/packList";
import type {ItemPriceMap} from "@Content/Modules/Market/ItemPrices";
import {isStale} from "@Content/Modules/Market/age";
import {getCurrent} from "@Content/Modules/Market/bidPrice";
import {canBeBid} from "@Content/Modules/Market/OwnAccounts";
import {getReceived} from "@Content/Modules/Market/profit";
import {MaxLevel} from "@Content/Modules/Community/BadgeLevels";
import getSmartCost from "@Content/Modules/Market/smartCost";
import type {SavedMarket} from "@Content/Modules/Market/savedMarket";
import {MinSales} from "@Content/Modules/Market/SoldCounts";

// All amounts are in hundredths, and what's received is after fees


/** What one copy brings when it's put up for sale */
interface SalePrice {
    received: number,
    isSure: boolean // false when only the lowest listing or only past sales are known. It can sell for less than that.
    loadedAt: number|null, // the oldest number it comes from, null when that was just loaded
    salesAt: number|null, // and each of them
    listingAt: number|null
}

/** What the extra copies of one item bring */
export interface DuplicateValue {
    afterOne: number, // extra copies that can be sold, this and the next one
    afterBadge: number|null, // null when that count isn't known, or when the item isn't for a badge
    isBadgeUnknown: boolean, // the first of those two
    each: SalePrice|null, // null when there's no price
    needsPrice: boolean, // not loaded or too old, and past sales don't give one either
    forSale: number|null,
    bid: {
        received: number,
        wanted: number|null,
        afterOne: number|null, // for all of the copies, null when it isn't known that many are wanted
        afterBadge: number|null,
        isOwn: boolean,
        loadedAt: number
    }|null,
    highRatio: number|null, // times the middle price of its set, only when it's far above
    highAt: number|null, // when the oldest price for that was loaded
    isPaid: boolean // people paid that much
}

export interface SetValue {
    received: number, // for one of each card the user has
    isSure: boolean,
    cards: number, // how many of them can be sold
    missing: number, // different cards
    missingListed: number, // the ones that are for sale
    missingCost: number, // see getSmartCost
    hasSmartBids: boolean,
    loadedAt: number // the oldest number
}

/**
 * The lower one of what people paid lately and the lowest listing. Nobody pays more than the listing.
 * @param listing Null when it isn't loaded, its price is null when nobody is selling one
 */
function getSalePrice(hash: string, listing: {price: number|null, loadedAt: number|null}|null, {recent}: SavedMarket): SalePrice|null {
    const sales = recent[hash];
    const usual = sales && sales.longCount >= MinSales ? sales.expected : null;
    if (usual !== null) {
        return {
            received: getReceived(Math.min(usual, listing?.price ?? Infinity)),
            isSure: listing !== null,
            loadedAt: getOldest([sales!.loadedAt, listing?.loadedAt]),
            salesAt: sales!.loadedAt ?? null,
            listingAt: listing?.loadedAt ?? null
        };
    }
    return typeof listing?.price === "number" ? {received: getReceived(listing.price), isSure: false, loadedAt: listing.loadedAt, salesAt: null, listingAt: listing.loadedAt} : null;
}

function getDuplicateValue({item, extra, extraAfterBadge}: Duplicate, prices: ItemPriceMap, market: SavedMarket): DuplicateValue {
    const {hash, appid} = item;
    // The copies that can't be sold are the ones to keep
    const sellable = countCopies(item, {marketableOnly: true});
    const afterOne = Math.min(extra, sellable);
    const afterBadge = typeof extraAfterBadge === "number" ? Math.min(extraAfterBadge, sellable) : null;

    const price = prices[hash];
    const {bid: saved, listing} = getCurrent(market.bids[hash], market.prices[hash], null);
    const game = market.cards.get(appid);
    const cards = game?.cards ?? [];
    const card = cards.find(card => card.hash === hash);

    let bid: DuplicateValue["bid"] = null;
    if (saved && saved.amount > 0) {
        const getTotal = (copies: number) => copies === 0 ? 0
            : saved.bidSteps ? getReceivedFor(saved.bidSteps, copies)
            : copies === 1 ? getReceived(saved.amount) : null;
        bid = {
            received: getReceived(saved.amount),
            wanted: saved.wanted ?? null,
            afterOne: getTotal(afterOne),
            afterBadge: afterBadge === null ? null : getTotal(afterBadge),
            isOwn: (market.ownOrders.get(hash) ?? []).some(order => canBeBid(order, saved)),
            loadedAt: saved.loadedAt
        };
    }

    let highRatio: number|null = null;
    let highAt: number|null = null;
    let isPaid = false;
    if (card && cards.length >= MinToCompare) {
        const middle = getMiddle(cards.map(({price}) => price));
        const sales = market.recent[hash];
        const paid = sales ? getPaid(sales) ?? 0 : null;
        const counted = paid === null ? card.price : Math.min(card.price, paid);
        if (isHighPrice(counted, middle)) {
            highRatio = counted / middle;
            isPaid = paid !== null;
            highAt = getOldest([game?.loadedAt, sales?.loadedAt]);
        }
    }

    // Without a current price an older one is shown with its age
    const known = price === undefined ? listing : {price: price === null ? null : Math.round(price * 100), loadedAt: null};
    const each = sellable === 0 ? null : getSalePrice(hash, known, market);
    const now = Date.now();
    const staleAt = listing?.isFromBid ? saved?.listingStaleAt : market.prices[hash]?.staleAt;
    const hasPrice = known !== null && staleAt !== undefined && !isStale({staleAt}, now);
    const sales = market.recent[hash];
    const hasSales = sales !== undefined && sales.longCount >= MinSales && sales.expected !== null && !isStale({staleAt: sales.staleAt ?? Infinity}, now);
    return {
        afterOne, afterBadge, bid, highRatio, highAt, isPaid, each,
        isBadgeUnknown: typeof extraAfterBadge === "string",
        needsPrice: sellable > 0 && price === undefined && !hasPrice && !hasSales,
        forSale: listing?.forSale ?? null
    };
}

/** By market hash */
export default function getDuplicateValues(duplicates: Duplicate[], prices: ItemPriceMap, market: SavedMarket): Map<string, DuplicateValue> {
    return new Map(duplicates.map(duplicate => [duplicate.item.hash, getDuplicateValue(duplicate, prices, market)]));
}

/** For the copies that are extra once the badge is made, or for all but one when that isn't known */
function getExtraValue({each, afterOne, afterBadge}: DuplicateValue|undefined = {} as DuplicateValue): number {
    return (each?.received ?? 0) * (afterBadge ?? afterOne ?? 0);
}

/** The games whose extra copies bring the most come first, and so do the items in each */
export function sortByValue(groups: Array<ItemGroup<Duplicate>>, values: ReadonlyMap<string, DuplicateValue>): Array<ItemGroup<Duplicate>> {
    const getValue = ({item}: Duplicate) => getExtraValue(values.get(item.hash));
    return groups
        .map(group => ({
            group: {...group, items: [...group.items].sort((a, b) => getValue(b) - getValue(a))},
            value: group.items.reduce((sum, entry) => sum + getValue(entry), 0)
        }))
        .sort((a, b) => b.value - a.value)
        .map(({group}) => group);
}

export interface DuplicateTotals {
    afterOne: number,
    afterBadge: number|null, // null when it isn't known for any item
    unpricedOne: number, // copies these two leave out, because they have no price
    unpricedBadge: number,
    pricedBadge: number, // copies
    withoutBadge: number, // different items with a price that afterBadge leaves out, because their count isn't known
    isSure: boolean,
    oldestOne: number|null, // when the oldest number in each of the two was loaded
    oldestBadge: number|null,
    needsPrice: number // different items
}

export function getTotals(values: Iterable<DuplicateValue>): DuplicateTotals {
    const totals: DuplicateTotals = {afterOne: 0, afterBadge: null, unpricedOne: 0, unpricedBadge: 0, pricedBadge: 0, withoutBadge: 0, isSure: true, oldestOne: null, oldestBadge: null, needsPrice: 0};
    for (const {each, needsPrice, afterOne, afterBadge, isBadgeUnknown} of values) {
        totals.needsPrice += Number(needsPrice);
        if (each) {
            totals.pricedBadge += afterBadge ?? 0;
        } else {
            totals.unpricedOne += afterOne;
            totals.unpricedBadge += afterBadge ?? 0;
        }
        if (each && (afterOne > 0 || afterBadge)) {
            totals.afterOne += each.received * afterOne;
            if (afterBadge !== null) {
                totals.afterBadge = (totals.afterBadge ?? 0) + each.received * afterBadge;
            }
            totals.withoutBadge += Number(isBadgeUnknown);
            totals.isSure &&= each.isSure;
            if (afterOne > 0) {
                totals.oldestOne = getOldest([totals.oldestOne, each.loadedAt]);
            }
            if (afterBadge) {
                totals.oldestBadge = getOldest([totals.oldestBadge, each.loadedAt]);
            }
        }
    }
    return totals;
}

/**
 * One of each normal card the user has, against the cards that are missing for the badge.
 * Null when the badge can't go any higher, or when the cards of the game or the size of its set aren't known.
 */
export function getSetValue(
    items: InventoryItem[], appid: number, setSize: number|undefined, level: number|undefined, market: SavedMarket
): SetValue|null {
    const game = market.cards.get(appid);
    const owned = new Set(getOwnedCards(items, appid));
    if (!game || !setSize || owned.size === 0 || owned.size > setSize || (level ?? 0) >= MaxLevel) {
        return null;
    }

    const listings = new Map(game.cards.map(({hash, price}) => [hash, price]));
    const held = items
        .filter(({hash, type}) => type === ItemType.TradingCard && owned.has(hash))
        .filter(item => countCopies(item, {marketableOnly: true}) > 0)
        .map(({hash}) => getSalePrice(hash, {price: listings.get(hash) ?? null, loadedAt: game.loadedAt}, market))
        .filter(price => price !== null);
    const missing = game.cards.filter(({hash}) => !owned.has(hash));
    if (held.length === 0 || missing.length > setSize - owned.size) {
        return null;
    }
    // The names of cards nobody sells aren't known here
    const smart = missing.length < setSize - owned.size ? null : getSmartCost(missing.map(({hash, price}) => {
        const {bid, listing} = getCurrent(market.bids[hash], market.prices[hash], null);
        return {
            bid,
            listing: listing && (listing.loadedAt ?? Infinity) >= game.loadedAt ? listing : {price, loadedAt: game.loadedAt},
            salesPerDay: market.getRate(hash)
        };
    }), Date.now());
    return {
        received: held.reduce((sum, {received}) => sum + received, 0),
        isSure: held.every(({isSure}) => isSure),
        cards: held.length,
        missing: setSize - owned.size,
        missingListed: missing.length,
        missingCost: smart?.amount ?? missing.reduce((sum, {price}) => sum + price, 0),
        hasSmartBids: smart !== null,
        loadedAt: getOldest([game.loadedAt, smart?.loadedAt, ...held.map(({loadedAt}) => loadedAt)])!
    };
}
