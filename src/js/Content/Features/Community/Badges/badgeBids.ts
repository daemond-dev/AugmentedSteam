import {type InventoryItem, ItemType} from "@Background/Modules/Inventory/_types";
import type {BadgeCards} from "@Content/Features/Community/Badges/badgeCards";
import type {TBuyOrder} from "@Content/Modules/Market/BuyOrders";
import {getAccountLabel} from "@Content/Modules/Market/CraftablePacks";
import type {KeptBid} from "@Content/Modules/Market/MarketBids";
import type {OwnOrder} from "@Content/Modules/Market/OwnAccounts";
import {formatAge, FreshAge, isOld, isStale} from "@Content/Modules/Market/age";
import checkOrder from "@Content/Modules/Market/orderCheck";

/** Everything that's saved about the bids on one game's cards */
export interface BadgeFacts {
    orders: TBuyOrder[], // of this game, of any type
    cards: BadgeCards, // which ones the user doesn't have
    getBid: (marketHash: string) => KeptBid|null, // null when none is known, or when a later listing rules it out
    isCard: (marketHash: string) => boolean|null, // null when that isn't known
    others: ReadonlyMap<string, OwnOrder[]> // of the user's other accounts
}

export interface BadgeBids {
    state: "highest"|"unchecked"|"outbid"|null,
    text: string,
    shortText: string, // for the binder view, where a badge is 160 pixels wide
    orders: TBuyOrder[], // all it was worked out from
    unchecked: TBuyOrder[], // the ones whose highest bid has to be loaded, only when that decides the state
    checkedAt: number[], // when the bids that decide the state were loaded
    needsItems: "page"|"age"|null, // why it isn't certain which cards the user has: the page shows other ones, or what's saved is too old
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

interface Outbid {
    order: TBuyOrder,
    bid: KeptBid
}

/** Of what's saved, however old */
function getOutbid(orders: TBuyOrder[], getBid: BadgeFacts["getBid"]): Outbid[] {
    return orders.flatMap(order => {
        const bid = getBid(order.marketHash);
        return bid && checkOrder(order, {bid}).outbid !== null ? [{order, bid}] : [];
    });
}

/** When its age has to be shown, or when it's stale */
function getNextChange({loadedAt, staleAt}: KeptBid, now: number): number {
    return [loadedAt + FreshAge, staleAt].find(time => time > now) ?? Infinity;
}

/** A bid that beat the user's can be gone again, so it's loaded again once it's old */
function getTimes(outbid: Outbid[], now: number): Pick<BadgeBids, "checkedAt"|"changesAt"|"unchecked"> {
    const times = outbid.map(({bid}) => bid.loadedAt);
    return {
        unchecked: outbid.filter(({bid}) => isStale(bid, now)).map(({order}) => order),
        checkedAt: times,
        changesAt: Math.min(Infinity, ...outbid.map(({bid}) => getNextChange(bid, now)))
    };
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
export default function checkBadge({orders, cards: {state, missing, isMissing}, getBid, isCard, others}: BadgeFacts, now: number): BadgeBids|null {
    const cards = Array.from(new Map(orders.map(order => [order.marketHash, {order, isCertain: isCard(order.marketHash)}])).values())
        .filter(({isCertain}) => isCertain !== false);
    if (missing <= 0 || cards.length === 0) {
        return null;
    }
    const result: BadgeBids = {state: null, text: "", shortText: "", orders: [], unchecked: [], checkedAt: [], needsItems: null, isMaybeOutbid: false, hasUnknownTypes: false, changesAt: Infinity};

    const wanted = cards.filter(({order}) => isMissing(order.marketHash));
    const certain = wanted.filter(({isCertain}) => isCertain).map(({order}) => order);
    const isMatching = state !== "page";
    if (isMatching && wanted.length === 0) {
        return null;
    }

    /** For orders that may not be for a missing card. No outline, but a bid that's known to be beaten is still said. */
    const getUncertain = (list: typeof cards, note: string): Partial<BadgeBids> & Pick<BadgeBids, "isMaybeOutbid"|"shortText"|"text"> => {
        const isOne = list.length === 1;
        const what = `${list.every(({isCertain}) => isCertain) ? "card" : "item"}${isOne ? "" : "s"} of this game`;
        const outbid = getOutbid(list.map(({order}) => order), getBid);
        if (outbid.length > 0) {
            return {
                ...getTimes(outbid, now),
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

    result.orders = (isMatching ? wanted : cards).map(({order}) => order);
    if (state !== "certain" || certain.length > missing) {
        const list = isMatching ? wanted : cards;
        return {
            ...result,
            ...getUncertain(list, list.length === 1 ? "maybe one you have" : "maybe ones you have"),
            needsItems: isMatching && certain.length <= missing ? "age" : "page"
        };
    }

    const checked = certain.map(order => {
        const bid = getBid(order.marketHash);
        return {order, bid, isFresh: bid !== null && !isStale(bid, now), check: checkOrder(order, {bid})};
    });
    result.checkedAt = checked.flatMap(({bid}) => bid?.loadedAt ?? []);
    result.changesAt = Math.min(Infinity, ...checked.flatMap(({bid}) => bid ? getNextChange(bid, now) : []));

    const outbid = getOutbid(certain, getBid);
    // With every missing card covered, the other orders can't be for cards
    result.hasUnknownTypes = certain.length < missing && wanted.length > certain.length;
    if (outbid.length > 0) {
        const uncovered = result.hasUnknownTypes ? 0 : missing - certain.length;
        const parts = [missing === 1 ? "Outbid on the missing card" : `Outbid on ${outbid.length} of ${missing} cards`];
        return {
            ...result,
            ...getTimes(outbid, now),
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
    const oldest = Math.min(...result.checkedAt);
    const age = isOld(oldest, now) ? formatAge(oldest, now) : null;
    if (unchecked.length === 0) {
        return {
            ...result,
            state: "highest",
            shortText: age ? `Highest bid ${age}` : missing === 1 ? "Highest bid" : `Highest bid on all ${missing}`,
            text: `${missing === 1 ? "Highest bid on the missing card" : `Highest bid on all ${missing} missing cards`}${age ? `, checked ${age}` : ""}`
        };
    }
    // The last that's known, when it was the highest bid on all of them
    const lastChecked = checked.every(({check}) => check.isHighest) ? formatAge(Math.min(...result.checkedAt), now) : null;
    return {
        ...result,
        state: "unchecked",
        shortText: lastChecked ? `Highest bid ${lastChecked}` : missing === 1 ? "Maybe outbid" : `Maybe outbid on ${unchecked.length}`,
        text: lastChecked
            ? `Highest bid on ${missing === 1 ? "the missing card" : `all ${missing} missing cards`}, checked ${lastChecked}`
            : missing === 1 ? "Bid on the missing card, maybe outbid" : `Bids on all ${missing} missing cards, maybe outbid on ${unchecked.length}`,
        // Also a current bid in another currency, the wallet's can have changed since it was loaded
        unchecked: unchecked.map(({order}) => order)
    };
}
