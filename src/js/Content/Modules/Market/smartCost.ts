import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
import {isStale} from "@Content/Modules/Market/age";
import type {TMarketBid} from "@Content/Modules/Market/MarketBids";
import getSmartBid from "@Content/Modules/Market/smartBid";

/** What's saved about one missing card, in hundredths */
export interface MissingCard {
    bid: (TMarketBid & {loadedAt?: number|null, staleAt?: number|null})|null, // without the times when it was just loaded
    listing: {price: number|null, loadedAt: number|null}|null, // the lowest one. Its price is null when nobody sells one.
    salesPerDay: number|null // see getSalesRates
}

export interface SmartCost {
    amount: number, // in hundredths, in the user's currency
    loadedAt: number, // the oldest bid
    staleAt: number
}

/** What a smart bid costs. Null without a bid, or when a later listing says that it's gone. */
function getPrice({bid, listing, salesPerDay}: MissingCard): number|null {
    if (!bid || bid.currency !== CurrencyManager.storeCurrency) {
        return null;
    }
    const isListingNewer = (listing?.loadedAt ?? 0) > (bid.loadedAt ?? Infinity);
    const lowest = (isListingNewer ? listing!.price : bid.lowestListing) || Infinity;
    return isListingNewer && bid.amount >= lowest ? null : Math.min(getSmartBid(bid, salesPerDay).price, lowest);
}

/**
 * The one rule for what the missing cards of a badge cost: smart bids when every card has a saved bid, the lowest listings otherwise.
 * A bid that's too old for how often its card sells only counts while the listings aren't newer. Sends nothing.
 * @param cards All of the missing ones
 * @returns null when the listings are the better answer
 */
export default function getSmartCost(cards: MissingCard[], now: number): SmartCost|null {
    const prices = cards.map(getPrice);
    if (cards.length === 0 || !prices.every(price => price !== null)) {
        return null;
    }
    const loadedAt = Math.min(...cards.map(({bid}) => bid!.loadedAt ?? now));
    const staleAt = Math.min(...cards.map(({bid}) => bid!.staleAt ?? Infinity));
    const areListingsNewer = cards.every(({listing}) => listing !== null)
        && Math.min(...cards.map(({listing}) => listing!.loadedAt ?? now)) > loadedAt;
    return isStale({staleAt}, now) && areListingsNewer
        ? null
        : {amount: prices.reduce((sum, price) => sum + price, 0), loadedAt, staleAt};
}
