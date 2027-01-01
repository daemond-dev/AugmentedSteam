import {formatCounts, formatItemPrice} from "@Content/Features/Community/Market/orderStatus";
import type {StatusLine} from "@Content/Features/Community/Market/ownRows";
import Price from "@Content/Modules/Currency/Price";
import {formatAge, getDaysSince, isOld, ListAge} from "@Content/Modules/Market/age";
import type {ListingCheck} from "@Content/Modules/Market/listingCheck";
import type {TMarketBid} from "@Content/Modules/Market/MarketBids";
import {getReceived, getSackPrice, hasKnownFees} from "@Content/Modules/Market/profit";
import type {RecentSales} from "@Content/Modules/Market/SoldCounts";

const LongListed = 30; // days
const GemsPerSack = 1000;

/** What else is known about a listing, everything can be missing */
export interface ListingFacts {
    price: number, // what the buyer pays, in hundredths
    marketHash: string,
    currency: string,
    listedAt: number|null,
    staleAge: number, // how long a price of this item stays good
    sales: RecentSales|null,
    gems: number|null,
    sack: TMarketBid|null
}

function getNotes({price, marketHash, currency, listedAt, sales, gems, sack}: ListingFacts, forSale: number|null, now: number): StatusLine[] {
    const notes: StatusLine[] = [];
    const counts = formatCounts([[forSale, "for sale"], [sales?.count, "sold in 30 days"]]);
    const salesAge = sales && isOld(sales.loadedAt, now, ListAge) ? `sales loaded ${formatAge(sales.loadedAt!, now)}` : "";
    const days = listedAt && getDaysSince(listedAt, now);
    const known = [days && days >= LongListed ? `Listed ${days.toLocaleString("en-US")} days ago` : "", counts, salesAge].filter(Boolean);
    if (known.length > 0) {
        notes.push({text: known.join(" · "), type: "note"});
    }
    if (sales?.expected && price > sales.expected) {
        notes.push({text: `People usually pay ${formatItemPrice(sales.expected, marketHash, currency)}.`});
    }
    // Gems can only be sold in sacks, and a sack only surely sells to the highest bid
    const sackPrice = sack && hasKnownFees(currency) ? getSackPrice(sack, "held") : null;
    const value = gems && sackPrice ? gems * sackPrice / GemsPerSack : 0;
    if (gems && value > getReceived(price)) {
        notes.push({text: `Turns into ${gems.toLocaleString("en-US")} gems. At the highest bid for a sack they sell for ${new Price(value / 100, currency)} after fees.`, type: "good"});
    }
    return notes;
}

/** Nothing is saved about it */
export function getUnknownStatus(facts: ListingFacts, now: number): StatusLine[] {
    return [{text: "Lowest price not checked", type: "note"}, ...getNotes(facts, null, now)];
}

/** How a listing stands against those of others */
export default function getListingStatus({state, others, maybeOwn, isOtherAccount, isOwnLowest, book}: ListingCheck, facts: ListingFacts, now: number): StatusLine[] {
    const {price, marketHash, currency} = facts;
    const age = isOld(book.loadedAt, now) ? ` ${formatAge(book.loadedAt, now)}` : "";
    const format = (amount: number) => formatItemPrice(amount, marketHash, currency);
    const lowest = `lowest listing${isOwnLowest ? " of others" : ""}`;

    const status = ((): StatusLine => {
        switch (state) {
            case "outpriced":
                if (maybeOwn !== null) {
                    return {text: `Outpriced by at least ${format(price - others!)}. Somebody else ${age ? "asked" : "asks"} ${format(others!)}${age}.`, type: "bad"};
                }
                return {text: `Outpriced by ${format(price - others!)}. The ${lowest} ${age ? "was" : "is"} ${format(others!)}${age}.`, type: "bad"};
            case "same":
                return {text: `Same price as the ${lowest}${age}`};
            case "lowest":
                return {text: `Lowest price${age}`, type: isOld(book.loadedAt, now, facts.staleAge) ? undefined : "good"};
            case "cheaperOwn":
                return {text: `Only your own copies ${age ? "were" : "are"} cheaper${age}`};
            case "maybeSame":
                return {text: `At the lowest price${age}. Others may ask the same.`};
            case "maybeOwn":
                return {text: `The lowest listing ${age ? "was" : "is"} ${format(maybeOwn!)}${age}. It may be ${isOtherAccount ? "from your other account" : "your own"}.`};
            case "unsure":
                return {text: `You sell a copy for ${format(book.lowest)}. Other listings not checked.`, type: "note"};
        }
    })();
    return [status, ...getNotes(facts, book.forSale, now)];
}
