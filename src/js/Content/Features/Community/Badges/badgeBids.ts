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
    bids: Record<string, KeptBid>,
    isCard: (marketHash: string) => boolean|null, // null when that isn't known
    others: ReadonlyMap<string, OwnOrder[]> // of the user's other accounts
}

export interface BadgeBids {
    state: "highest"|"unchecked"|"outbid"|null,
    text: string,
    shortText: string, // for the binder view, where a badge is 160 pixels wide
    unchecked: string[], // market hashes whose highest bid has to be loaded, only when that decides the state
    isUnmatched: boolean, // it isn't certain which of the cards with an order the user has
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

function getOutbidText(outbid: Array<{order: TBuyOrder, bid: KeptBid}>, missing: number, uncovered: number, others: BadgeFacts["others"], now: number): string {
    const parts = [missing === 1 ? "Outbid on the missing card" : `Outbid on ${outbid.length} of ${missing} cards`];
    if (uncovered > 0) {
        parts.push(`no bid on ${uncovered}`);
    }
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
export default function checkBadge(row: BadgeRow, {orders, items, bids, isCard, others}: BadgeFacts, now: number): BadgeBids|null {
    const missing = row.size - row.collected;
    const cards = Array.from(new Map(orders.map(order => [order.marketHash, {order, isCertain: isCard(order.marketHash)}])).values())
        .filter(({isCertain}) => isCertain !== false);
    if (missing <= 0 || cards.length === 0) {
        return null;
    }
    const result: BadgeBids = {state: null, text: "", shortText: "", unchecked: [], isUnmatched: false, hasUnknownTypes: false, changesAt: Infinity};

    const owned = new Set(items?.map(({hash}) => hash));
    const wanted = cards.filter(({order}) => !owned.has(order.marketHash));
    const certain = wanted.filter(({isCertain}) => isCertain).map(({order}) => order);
    if (!items || !isMatch(row, items) || certain.length > missing) {
        const isOne = cards.length === 1;
        const what = cards.every(({isCertain}) => isCertain) ? (isOne ? "card" : "cards") : (isOne ? "item" : "items");
        return {
            ...result,
            isUnmatched: true,
            shortText: isOne ? "1 bid, not matched" : `${cards.length} bids, not matched`,
            text: isOne ? `Bid on 1 ${what} of this game, maybe one you have` : `Bids on ${cards.length} ${what} of this game, maybe ones you have`
        };
    }
    if (wanted.length === 0) {
        return null;
    }

    const checked = certain.map(order => {
        const bid = bids[order.marketHash] ?? null;
        return {order, bid, isFresh: bid !== null && !isOld(bid.loadedAt, now), check: checkOrder(order, {bid})};
    });
    result.changesAt = Math.min(...checked.filter(({isFresh}) => isFresh).map(({bid}) => bid!.loadedAt + FreshAge));

    const outbid = checked.flatMap(({order, bid, check}) => bid && check.outbid !== null ? [{order, bid}] : []);
    // With every missing card covered, the other orders can't be for cards
    result.hasUnknownTypes = certain.length < missing && wanted.length > certain.length;
    if (outbid.length > 0) {
        return {
            ...result,
            state: "outbid",
            shortText: missing === 1 ? "Outbid" : `Outbid on ${outbid.length} of ${missing}`,
            text: getOutbidText(outbid, missing, result.hasUnknownTypes ? 0 : missing - certain.length, others, now)
        };
    }
    if (result.hasUnknownTypes) {
        return {
            ...result,
            shortText: wanted.length === 1 ? "1 bid, not matched" : `${wanted.length} bids, not matched`,
            text: wanted.length === 1 ? "Bid on 1 item of this game, maybe not a card" : `Bids on ${wanted.length} items of this game, maybe not all cards`
        };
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
        // A bid in another currency can't be compared, however often it's loaded
        unchecked: unchecked.filter(({isFresh}) => !isFresh).map(({order}) => order.marketHash)
    };
}
