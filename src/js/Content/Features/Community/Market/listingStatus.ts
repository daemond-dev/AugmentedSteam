import {formatCounts, formatItemPrice} from "@Content/Features/Community/Market/orderStatus";
import type {StatusLine} from "@Content/Features/Community/Market/ownRows";
import Price from "@Content/Modules/Currency/Price";
import {formatAge, getDaysSince, isOld} from "@Content/Modules/Market/age";
import type {ListingCheck} from "@Content/Modules/Market/listingCheck";
import type {TMarketBid} from "@Content/Modules/Market/MarketBids";
import {getReceived, hasKnownFees, isWorthMoreAsGems} from "@Content/Modules/Market/profit";
import type {RecentSales} from "@Content/Modules/Market/SoldCounts";

const LongListed = 30; // days
const GemsPerSack = 1000;

/** What else is known about a listing, everything can be missing */
export interface ListingFacts {
    price: number, // what the buyer pays, in hundredths
    marketHash: string,
    currency: string,
    listedAt: number|null,
    sales: RecentSales|null,
    gems: number|null,
    sack: TMarketBid|null
}

function getNotes({price, marketHash, currency, listedAt, sales, gems, sack}: ListingFacts, forSale: number|null, now: number): StatusLine[] {
    const notes: StatusLine[] = [];
    const counts = formatCounts([[forSale, "for sale"], [sales?.count, "sold in 30 days"]]);
    const days = listedAt && getDaysSince(listedAt, now);
    if (counts) {
        notes.push({text: `${days && days >= LongListed ? `Listed ${days.toLocaleString("en-US")} days ago · ` : ""}${counts}`, type: "note"});
    }
    if (sales?.expected && price > sales.expected) {
        notes.push({text: `People usually pay ${formatItemPrice(sales.expected, marketHash, currency)}.`});
    }
    // Gems can only be sold in sacks
    if (gems && sack && sack.lowestListing > 0 && hasKnownFees(currency) && isWorthMoreAsGems(gems, price, sack.lowestListing)) {
        const value = gems * getReceived(sack.lowestListing) / GemsPerSack / 100;
        notes.push({text: `Turns into ${gems.toLocaleString("en-US")} gems. In sacks they sell for ${new Price(value, currency)} after fees.`, type: "good"});
    }
    return notes;
}

/** Nothing was loaded about it in the last day */
export function getUnknownStatus(facts: ListingFacts, now: number): StatusLine[] {
    return [{text: "Lowest price not checked", type: "note"}, ...getNotes(facts, null, now)];
}

/** How a listing stands against those of others */
export default function getListingStatus({state, others, isOwnLowest, book}: ListingCheck, facts: ListingFacts, lowestOwn: number, now: number): StatusLine[] {
    const {price, marketHash, currency} = facts;
    const age = isOld(book.loadedAt, now) ? ` ${formatAge(book.loadedAt, now)}` : "";
    const format = (amount: number) => formatItemPrice(amount, marketHash, currency);
    const lowest = `lowest listing${isOwnLowest ? " of others" : ""}`;

    const status = ((): StatusLine => {
        switch (state) {
            case "outpriced":
                return {text: `Outpriced by ${format(price - others!)}. The ${lowest} ${age ? "was" : "is"} ${format(others!)}${age}.`, type: "bad"};
            case "same":
                return {text: `Same price as the ${lowest}${age}`};
            case "lowest":
                return {text: `Lowest price${age}`, type: age ? undefined : "good"};
            case "cheaperOwn":
                return {text: `Only your own copies ${age ? "were" : "are"} cheaper${age}`};
            case "unsure":
                return {text: `You sell a copy for ${format(lowestOwn)}. Other listings not checked.`, type: "note"};
        }
    })();
    return [status, ...getNotes(facts, book.forSale, now)];
}
