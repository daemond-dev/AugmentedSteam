import Price from "@Content/Modules/Currency/Price";
import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
import type {TMarketBid} from "@Content/Modules/Market/MarketBids";
import WalletFees from "@Content/Modules/Market/WalletFees";

/** "lowest" is the same as the highest bid, "above" is one step over it */
export type BidType = "lowest"|"above";

/** "smart" is one of the two for each item, see getSmartBid */
export type BidChoice = BidType|"smart";

/** Hash of the page to buy several items, FMultibuyBids fills in the bids when it's there */
export const BidHashes: Record<BidChoice, string> = {
    smart: "#as-bid-smart",
    lowest: "#as-bid-lowest",
    above: "#as-bid-above"
};

/** In hundredths, even for currencies that don't use decimals */
export function getStep(currency: string): number {
    return CurrencyManager.getCurrencyInfo(currency).format.places === 0 ? 100 : 1;
}

/** In hundredths, like the bids themselves */
export function getBidPrice({amount, currency}: TMarketBid, type: BidType): number {
    const step = getStep(currency);
    if (amount <= 0) {
        return Math.max(3 * step, WalletFees.lowestPrice); // Steam doesn't accept orders under $0.03
    }
    return amount + (type === "above" ? step : 0);
}

/** Copies wanted at the highest bid, null when that isn't known */
export function getTopCopies({amount, bidSteps}: Pick<TMarketBid, "amount"|"bidSteps">): number|null {
    const [first] = bidSteps ?? [];
    return first?.[0] === amount ? first[1] : null;
}

/** Copies for sale at the lowest price, null when that isn't known */
export function getLowestCopies({lowestListing, listingSteps}: Pick<TMarketBid, "lowestListing"|"listingSteps">): number|null {
    const [first] = listingSteps ?? [];
    return first?.[0] === lowestListing ? first[1] : null;
}

/** "$0.05 (12)", with how many there are at exactly that price when it's known */
export function formatCopies(price: Price, copies: number|null): string {
    return copies === null ? price.toString() : `${price.toString()} (${copies.toLocaleString("en-US")})`;
}

/**
 * Steam sells a listing to a bid that's as high. So when a lower listing was loaded later, the bid was gone by then.
 * @param bid In hundredths, without the time when it was just loaded
 * @param listing The lowest one, its value isn't in hundredths
 */
function isBidOutdated(
    bid: {amount: number, loadedAt?: number},
    listing: {value: number|null, loadedAt?: number}
): boolean {
    return (listing.loadedAt ?? 0) > (bid.loadedAt ?? Infinity)
        && listing.value !== null && bid.amount >= Math.round(listing.value * 100);
}

/** Without the time when it was just loaded */
type Bid = TMarketBid & {loadedAt?: number};

/** What's known about one item now, in hundredths */
export interface CurrentItem<T extends Bid = Bid> {
    bid: T|null, // also null when a later listing rules it out
    listing: { // the newest answer, null when nothing was loaded
        price: number|null, // null when none are for sale
        forSale: number|null,
        loadedAt: number|null, // null when it was just loaded
        isFromBid: boolean // it came with the bid, a search for prices is the other source
    }|null,
    outdatedBidAt: number|null // when a bid was loaded that was ruled out. It counts as not loaded, see newerThan of MarketBids.getSavedOrFetch.
}

/**
 * The bid is usually the newer one, the last copy could have been sold since the prices were loaded.
 * Both are kept for months, so a price can also be the newer one. Then it says what's for sale.
 * @param price Without a time it isn't newer than a bid
 * @param currency Leaves out a bid in another one, null for any. The price has to be in it already.
 */
export function getCurrent<T extends Bid>(
    bid: T|undefined,
    price: {value: number|null, forSale: number|null, loadedAt?: number}|undefined,
    currency: string|null
): CurrentItem<T> {
    const known = bid && (currency === null || bid.currency === currency) ? bid : null;
    if (known && (price?.loadedAt ?? 0) <= (known.loadedAt ?? Infinity)) {
        return {
            bid: known,
            listing: {
                price: known.lowestListing > 0 ? known.lowestListing : null,
                forSale: known.forSale ?? price?.forSale ?? null,
                loadedAt: known.loadedAt ?? null,
                isFromBid: true
            },
            outdatedBidAt: null
        };
    }
    const isOutdated = known !== null && price !== undefined && isBidOutdated(known, price);
    return {
        bid: isOutdated ? null : known,
        listing: price ? {
            price: price.value === null ? null : Math.round(price.value * 100),
            forSale: price.forSale,
            loadedAt: price.loadedAt ?? null,
            isFromBid: false
        } : null,
        outdatedBidAt: isOutdated ? known.loadedAt ?? null : null
    };
}

/** "+$0.01" */
export function formatStep(currency: string = CurrencyManager.storeCurrency): string {
    return `+${new Price(getStep(currency) / 100, currency).toString()}`;
}
