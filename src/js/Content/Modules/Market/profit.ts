import Currencies from "@Core/Currencies";
import Price from "@Content/Modules/Currency/Price";
import {getBidPrice} from "@Content/Modules/Market/bidPrice";
import getReceivedAmount from "@Content/Modules/Market/getReceivedAmount";
import type {TMarketBid} from "@Content/Modules/Market/MarketBids";
import WalletFees from "@Content/Modules/Market/WalletFees";

// All amounts are in hundredths

const GemsPerSack = 1000;
const HighListing = 1.5; // times the usual price, the same line as for a card that's listed far above its set

/** Steam's fees aren't known for currencies without decimals. The currency itself is missing when it couldn't be loaded. */
export function hasKnownFees(currency: string|undefined): boolean {
    return (Currencies.find(({abbr}) => abbr === currency)?.format.places ?? 0) > 0;
}

/**
 * Three prices for the same gems, all from the one saved answer about the sack:
 * its lowest listing, a buy order one step over the highest bid, and what a sack sells for after fees.
 * The last one is what gems the user already has are worth, since selling them is the other thing to do with them.
 */
export type GemBasis = "listing"|"bid"|"held";

/** For a sack, in hundredths. Null when that side of the market is empty. */
export function getSackPrice(sack: TMarketBid, basis: GemBasis): number|null {
    if (basis === "listing") {
        return sack.lowestListing > 0 ? sack.lowestListing : null;
    }
    if (sack.amount <= 0) {
        return null;
    }
    return basis === "bid" ? getBidPrice(sack, "above") : getReceived(sack.amount);
}

/** What the gems cost when they're bought in sacks. Rounded, so that the numbers on the page add up. */
export function getGemsCost(gems: number, sackPrice: number): number {
    return Math.round(gems * sackPrice / GemsPerSack);
}

/** What's left after the fees, nothing for bids that are too low to sell to */
export function getReceived(paid: number): number {
    return paid < WalletFees.lowestPrice ? 0 : getReceivedAmount(paid);
}

/** Making a booster pack from bought gems and selling it to the highest bid, null when that can't be said */
export function getPackProfit(gems: number, bid: TMarketBid, sack: TMarketBid, basis: GemBasis = "listing"): number|null {
    const sackPrice = getSackPrice(sack, basis);
    if (bid.amount < WalletFees.lowestPrice || sackPrice === null || bid.currency !== sack.currency || !hasKnownFees(bid.currency)) {
        return null;
    }
    return getReceived(bid.amount) - getGemsCost(gems, sackPrice);
}

/**
 * The lowest listing that's left once somebody bought a copy at it. The one who bought it sells against that one.
 * Infinity when nothing is left, null when the copies at each price aren't known.
 */
export function getNextListing({lowestListing, forSale, listingSteps}: Pick<TMarketBid, "lowestListing"|"forSale"|"listingSteps">): number|null {
    const [first, second] = listingSteps ?? [];
    if (first?.[0] === lowestListing) {
        if (first[1] >= 2) {
            return lowestListing;
        }
        if (second) {
            return second[0];
        }
    }
    return forSale === 1 ? Infinity : null;
}

/** Bought at the lowest listing and sold again, at the usual price or at the next listing if that's lower */
export function getResaleProfit(listing: number, usual: number, next: number): number {
    return getReceived(Math.min(usual, next)) - listing;
}

/** How many times the usual price the lowest listing is. Null unless it's far above. */
export function getHighRatio(listing: number, usual: number|null): number|null {
    return listing > 0 && usual && listing > usual * HighListing ? listing / usual : null;
}

/** "+$0.05" or "-$0.12" */
export function formatProfit(profit: number, currency: string): string {
    const sign = profit > 0 ? "+" : profit < 0 ? "-" : "";
    return sign + new Price(Math.abs(profit) / 100, currency).toString();
}

/** Gems can only be sold in sacks, so both sides are what's left after fees */
export function isWorthMoreAsGems(gems: number, price: number, sackPrice: number): boolean {
    return gems * getReceived(sackPrice) / GemsPerSack > getReceived(price);
}
