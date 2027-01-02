import {formatStep, getBidPrice, getTopCopies, type BidType} from "@Content/Modules/Market/bidPrice";
import type {TMarketBid} from "@Content/Modules/Market/MarketBids";

const MaxDays = 3; // of sales, a longer queue gets a step more
const LongQueue = 20; // copies, when nothing says how often the item sells

/** What a smart bid does for one item, and the numbers it comes from */
export interface SmartBid {
    type: BidType, // the same as the highest bid, or one step over it
    price: number, // in hundredths
    queue: number|null, // copies wanted at the highest bid, they're all bought first. Null when that isn't known.
    days: number|null, // how long the queue is in days of sales. Null without sales, Infinity when none were sold.
    buysNow: boolean // the lowest listing costs this much
}

/** An order that's as high as the lowest listing buys that copy */
export function isBuyingNow({lowestListing}: TMarketBid, price: number): boolean {
    return lowestListing > 0 && price >= lowestListing;
}

/**
 * Joins the queue at the highest bid when it's short for how often the item sells, and goes over a long one.
 * Sends nothing, the copies at each price come with the bid.
 * @param salesPerDay See getSalesRates. Null when it isn't known.
 */
export default function getSmartBid(bid: TMarketBid, salesPerDay: number|null): SmartBid {
    const queue = getTopCopies(bid);
    const days = queue === null || salesPerDay === null ? null : queue / salesPerDay;
    const isLong = days === null ? (queue ?? 0) >= LongQueue : days > MaxDays;
    const type = isLong ? "above" : "lowest";
    const price = getBidPrice(bid, type);
    return {type, price, queue, days, buysNow: isBuyingNow(bid, price)};
}

/** "Adds $0.01. 300 wanted at $0.06, 150 days of sales.", what a smart bid does for one item and why */
export function formatSmartBid(smart: SmartBid, highestBid: string, currency?: string): string {
    const queue = formatQueue(smart, highestBid);
    return [
        smart.type === "above" ? `Adds ${formatStep(currency).slice(1)}.` : "",
        queue ? `${queue}.` : "",
        smart.buysNow ? "Buys the lowest listing right away." : ""
    ].filter(Boolean).join(" ");
}

/** "300 wanted at $0.06, 150 days of sales", empty when the queue isn't known */
export function formatQueue({queue, days}: SmartBid, highestBid: string): string {
    if (queue === null) {
        return "";
    }
    const sales = days === null ? ""
        : days === Infinity ? ", none sold in 90 days"
        : days < 1 ? ", under a day of sales"
        : `, ${Math.round(days).toLocaleString("en-US")} ${Math.round(days) === 1 ? "day" : "days"} of sales`;
    return `${queue.toLocaleString("en-US")} wanted at ${highestBid}${sales}`;
}
