import {type InventoryItem, ItemType} from "@Background/Modules/Inventory/_types";
import type {TBuyOrder} from "@Content/Modules/Market/BuyOrders";
import {getAccountLabel} from "@Content/Modules/Market/CraftablePacks";
import type {KeptBid} from "@Content/Modules/Market/MarketBids";
import type {OwnOrder} from "@Content/Modules/Market/OwnAccounts";
import {formatAge, FreshAge, isOld} from "@Content/Modules/Market/age";
import checkOrder from "@Content/Modules/Market/orderCheck";

/** A badge that can still be made, as the page shows it */
export interface BadgeRow {
    appid: number,
    collected: number,
    size: number,
    // The pictures of at most 5 cards, whatever the size of the set. Never enough to count with.
    ownedIcons: string[],
    missingIcons: string[]
}

/** Everything that's saved about the bids on one game's cards */
export interface BadgeFacts {
    orders: TBuyOrder[], // of this game, of any type
    items: InventoryItem[]|null, // the cards of this game the user has, null when no items are saved
    itemsAt: number, // when they were loaded
    bids: Record<string, KeptBid>,
    isCard: (marketHash: string) => boolean|null, // null when that isn't known
    others: ReadonlyMap<string, OwnOrder[]> // of the user's other accounts
}

export interface BadgeBids {
    state: "highest"|"unchecked"|"outbid"|null,
    text: string,
    shortText: string, // for the binder view, where a badge is 160 pixels wide
    unchecked: TBuyOrder[], // the ones whose highest bid has to be loaded, only when that decides the state
    needsItems: "page"|"age"|null, // why it isn't certain which cards the user has: the page shows other ones, or the items are too old
    isMaybeOutbid: boolean, // on something that isn't a missing card for certain
    hasUnknownTypes: boolean, // some orders can be for a background or an emoticon
    changesAt: number // when the first of the bids gets too old
}

const NotCard = / Booster Pack$| \((?:Foil|Foil Trading Card|Profile Background|Emoticon)\)$|^\d+-:.+:$/;

/** What the name alone says about its type */
export function isCardName(marketHash: string): boolean|null {
    return NotCard.test(marketHash) ? false : marketHash.endsWith(" (Trading Card)") || null;
}

export function isNormalCard({type, isFoil}: InventoryItem): boolean {
    return type === ItemType.TradingCard && !isFoil;
}

/** Whether the saved items are the ones the page was made with. The pictures notice a card that was traded for another one. */
function isMatch({collected, ownedIcons, missingIcons}: BadgeRow, items: InventoryItem[]): boolean {
    const icons = new Set(items.map(({icon}) => icon));
    return items.length === collected
        && ownedIcons.every(icon => icons.has(icon))
        && !missingIcons.some(icon => icons.has(icon));
}

/**
 * Whether the pictures show all the cards the user has, or all the missing ones. Those of a large set don't,
 * and then nothing on the page tells when one card was traded for another.
 */
function showsAll({collected, size, ownedIcons, missingIcons}: BadgeRow): boolean {
    return new Set(ownedIcons).size === collected || new Set(missingIcons).size === size - collected;
}

interface Outbid {
    order: TBuyOrder,
    bid: KeptBid
}

/** Of what's saved, up to a day old */
function getOutbid(orders: TBuyOrder[], bids: BadgeFacts["bids"]): Outbid[] {
    return orders.flatMap(order => {
        const bid = bids[order.marketHash];
        return bid && checkOrder(order, {bid}).outbid !== null ? [{order, bid}] : [];
    });
}

function getOutbidText(parts: string[], outbid: Outbid[], others: BadgeFacts["others"], now: number): string {
    const oldest = Math.min(...outbid.map(({bid}) => bid.loadedAt));
    if (isOld(oldest, now)) {
        parts.push(`checked ${formatAge(oldest, now)}`);
    }

    const own = outbid.flatMap(({order, bid}) =>
        others.get(order.marketHash)?.filter(({price, currency}) => currency === bid.currency && price === bid.amount).slice(0, 1) ?? []
    );
    let note = "";
    if (own.length > 0) {
        const {loadedAt} = own.reduce((a, b) => a.loadedAt < b.loadedAt ? a : b);
        const names = Array.from(new Set(own.map(getAccountLabel))).join(" and ");
        note = outbid.length === 1
            ? ` The highest bid may be from ${names}, whose orders were loaded ${formatAge(loadedAt, now)}.`
            : ` ${own.length} of the highest bids may be from ${names}, whose orders were loaded ${formatAge(loadedAt, now)}.`;
    }
    return `${parts.join(", ")}${note ? `.${note}` : ""}`;
}

/** What the user's bids on the cards of one badge come to. Null when there are none on cards that are missing. */
export default function checkBadge(row: BadgeRow, {orders, items, itemsAt, bids, isCard, others}: BadgeFacts, now: number): BadgeBids|null {
    const missing = row.size - row.collected;
    const cards = Array.from(new Map(orders.map(order => [order.marketHash, {order, isCertain: isCard(order.marketHash)}])).values())
        .filter(({isCertain}) => isCertain !== false);
    if (missing <= 0 || cards.length === 0) {
        return null;
    }
    const result: BadgeBids = {state: null, text: "", shortText: "", unchecked: [], needsItems: null, isMaybeOutbid: false, hasUnknownTypes: false, changesAt: Infinity};

    const owned = new Set(items?.map(({hash}) => hash));
    const wanted = cards.filter(({order}) => !owned.has(order.marketHash));
    const certain = wanted.filter(({isCertain}) => isCertain).map(({order}) => order);
    const isMatching = items !== null && isMatch(row, items);
    if (isMatching && wanted.length === 0) {
        return null;
    }

    /** For orders that may not be for a missing card. No outline, but a bid that's known to be beaten is still said. */
    const getUncertain = (list: typeof cards, note: string): Pick<BadgeBids, "isMaybeOutbid"|"shortText"|"text"> => {
        const isOne = list.length === 1;
        const what = `${list.every(({isCertain}) => isCertain) ? "card" : "item"}${isOne ? "" : "s"} of this game`;
        const outbid = getOutbid(list.map(({order}) => order), bids);
        if (outbid.length > 0) {
            return {
                isMaybeOutbid: true,
                shortText: isOne ? "Outbid, not matched" : `Outbid on ${outbid.length}, not matched`,
                text: getOutbidText([`Outbid on ${isOne ? "1" : `${outbid.length} of ${list.length}`} ${what}`, note], outbid, others, now)
            };
        }
        return {
            isMaybeOutbid: false,
            shortText: `${list.length} ${isOne ? "bid" : "bids"}, not matched`,
            text: `${isOne ? "Bid" : "Bids"} on ${list.length} ${what}, ${note}`
        };
    };

    const dependsOnAge = !showsAll(row);
    if (!isMatching || certain.length > missing || (dependsOnAge && isOld(itemsAt, now))) {
        const list = isMatching ? wanted : cards;
        return {
            ...result,
            ...getUncertain(list, list.length === 1 ? "maybe one you have" : "maybe ones you have"),
            needsItems: isMatching && certain.length <= missing ? "age" : "page"
        };
    }

    const checked = certain.map(order => {
        const bid = bids[order.marketHash] ?? null;
        return {order, bid, isFresh: bid !== null && !isOld(bid.loadedAt, now), check: checkOrder(order, {bid})};
    });
    result.changesAt = Math.min(dependsOnAge ? itemsAt + FreshAge : Infinity, ...checked.filter(({isFresh}) => isFresh).map(({bid}) => bid!.loadedAt + FreshAge));

    const outbid = getOutbid(certain, bids);
    // With every missing card covered, the other orders can't be for cards
    result.hasUnknownTypes = certain.length < missing && wanted.length > certain.length;
    if (outbid.length > 0) {
        const uncovered = result.hasUnknownTypes ? 0 : missing - certain.length;
        const parts = [missing === 1 ? "Outbid on the missing card" : `Outbid on ${outbid.length} of ${missing} cards`];
        return {
            ...result,
            state: "outbid",
            shortText: missing === 1 ? "Outbid" : `Outbid on ${outbid.length} of ${missing}`,
            text: getOutbidText(uncovered > 0 ? [...parts, `no bid on ${uncovered}`] : parts, outbid, others, now)
        };
    }
    if (result.hasUnknownTypes) {
        return {...result, ...getUncertain(wanted, wanted.length === 1 ? "maybe not a card" : "maybe not all cards")};
    }
    if (certain.length < missing) {
        const shortText = `${certain.length === 1 ? "Bid" : "Bids"} on ${certain.length} of ${missing}`;
        return {...result, shortText, text: `${shortText} missing cards`};
    }

    const unchecked = checked.filter(({isFresh, check}) => !isFresh || check.isHighest === null);
    if (unchecked.length === 0) {
        return {
            ...result,
            state: "highest",
            shortText: missing === 1 ? "Highest bid" : `Highest bid on all ${missing}`,
            text: missing === 1 ? "Highest bid on the missing card" : `Highest bid on all ${missing} missing cards`
        };
    }
    return {
        ...result,
        state: "unchecked",
        shortText: missing === 1 ? "Bid not checked" : `${unchecked.length} of ${missing} not checked`,
        text: missing === 1 ? "Bid on the missing card, not checked" : `Bids on all ${missing} missing cards, ${unchecked.length} not checked`,
        // Also a current bid in another currency, the wallet's can have changed since it was loaded
        unchecked: unchecked.map(({order}) => order)
    };
}
