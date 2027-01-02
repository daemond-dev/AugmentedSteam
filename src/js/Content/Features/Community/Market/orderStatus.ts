import type {StatusLine} from "@Content/Features/Community/Market/ownRows";
import Price from "@Content/Modules/Currency/Price";
import {getTopCopies} from "@Content/Modules/Market/bidPrice";
import {formatAge, isOld, isStale, ListAge} from "@Content/Modules/Market/age";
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

/** What else speaks for or against the order */
function getFacts({order: {marketHash, currency}, check: {loss, gems}, owned}: CheckedOrder, now: number): StatusLine[] {
    const format = (amount: number) => formatItemPrice(amount, marketHash, currency);
    const lines: StatusLine[] = [];
    if (loss) {
        const sale = loss.amount > 0 ? `Selling at that loses ${format(loss.amount)} after fees.` : "Selling at that earns nothing after fees.";
        const age = isOld(loss.loadedAt, now, ListAge) ? ` Sales loaded ${formatAge(loss.loadedAt!, now)}.` : "";
        lines.push({text: `People usually pay ${format(loss.usual)}. ${sale}${age}`, type: "bad"});
    }
    if (owned > 0) {
        lines.push({text: `You already have ${owned === 1 ? "this card" : `${owned.toLocaleString("en-US")} of this card`}.`, type: "bad"});
    }
    if (gems) {
        lines.push({text: `Turns into ${gems.count.toLocaleString("en-US")} gems, ${format(gems.saved)} cheaper than in a sack.`, type: "good"});
    }
    return lines;
}

/** Whether its row says more than how high the bid is */
export function isFlagged({check, owned}: CheckedOrder): boolean {
    return check.isClosed || check.outbid !== null || check.loss !== null || check.gems !== null || owned > 0;
}

/** How a buy order stands against the highest bid that was loaded last, and what else there is to know about it */
export default function getOrderStatus(checked: CheckedOrder, now: number): StatusLine[] {
    const {order, check, bid, isOtherAccount} = checked;
    const {price, quantity, currency, marketHash} = order;
    if (check.isClosed) {
        return [{text: "This item can no longer be bought or sold.", type: "bad"}];
    }
    if (check.isHighest === null || !bid) {
        return [{text: bid ? "Highest bid not known" : "Highest bid not checked", type: "note"}, ...getFacts(checked, now)];
    }

    const age = isOld(bid.loadedAt, now) ? ` ${formatAge(bid.loadedAt, now)}` : "";
    const counts = formatCounts([[bid.wanted, "wanted"], [bid.forSale, "for sale"]]);
    const notes: StatusLine[] = [...getFacts(checked, now), ...counts ? [{text: counts, type: "note" as const}] : []];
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
    const wanted = isShared ? getTopCopies(bid) : null;
    const queue = wanted === null ? "" : `, ${wanted.toLocaleString("en-US")} wanted at it`;
    return [{text: `${isShared ? "Same as the highest bid" : "Highest bid"}${age}${queue}`, type: isShared || isStale(bid, now) ? undefined : "good"}, ...notes];
}
