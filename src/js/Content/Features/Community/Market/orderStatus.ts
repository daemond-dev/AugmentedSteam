import type {StatusLine} from "@Content/Features/Community/Market/ownRows";
import Price from "@Content/Modules/Currency/Price";
import {formatAge, isOld, isStale} from "@Content/Modules/Market/age";
import {isPackHash, type CheckedOrder} from "@Content/Modules/Market/orderCheck";
import {formatPackPrice} from "@Content/Modules/Market/packPrice";

/** In a row about one item. A booster pack also gets the price per card. */
export function formatItemPrice(amount: number, marketHash: string, currency: string): string {
    return isPackHash(marketHash) ? formatPackPrice(amount / 100, currency) : new Price(amount / 100, currency).toString();
}

/** "7 wanted · 45 for sale", empty when nothing is known */
export function formatCounts(counts: Array<[count: number|null|undefined, what: string]>): string {
    return counts.filter(([count]) => typeof count === "number")
        .map(([count, what]) => `${count!.toLocaleString("en-US")} ${what}`)
        .join(" · ");
}

/** How a buy order stands against the highest bid that was loaded last */
export default function getOrderStatus({order, check, bid, isOtherAccount}: CheckedOrder, now: number): StatusLine[] {
    const {price, quantity, currency, marketHash} = order;
    if (check.isClosed) {
        return [{text: "This item can no longer be bought or sold.", type: "bad"}];
    }
    if (check.isHighest === null || !bid) {
        return [{text: bid ? "Highest bid not known" : "Highest bid not checked", type: "note"}];
    }

    const age = isOld(bid.loadedAt, now) ? ` ${formatAge(bid.loadedAt, now)}` : "";
    const counts = formatCounts([[bid.wanted, "wanted"], [bid.forSale, "for sale"]]);
    const notes: StatusLine[] = counts ? [{text: counts, type: "note"}] : [];
    if (check.outbid !== null) {
        const highest = formatItemPrice(bid.amount, marketHash, currency);
        return [{
            text: `Outbid by ${formatItemPrice(check.outbid, marketHash, currency)}. The highest bid ${age ? "was" : "is"} ${highest}${age}.${
                isOtherAccount ? " It may be from your other account." : ""}`,
            type: "bad"
        }, ...notes];
    }
    // Older orders at the same price are filled first
    const [top] = bid.bidSteps ?? [];
    // One that was placed after the bid was loaded isn't part of it, so that bid is somebody else's
    const isNewer = bid.amount === price && (order.placedAt ?? 0) > bid.loadedAt;
    const isShared = isNewer || (top?.[0] === price && top[1] > quantity);
    return [{text: `${isShared ? "Same as the highest bid" : "Highest bid"}${age}`, type: isShared || isStale(bid, now) ? undefined : "good"}, ...notes];
}
