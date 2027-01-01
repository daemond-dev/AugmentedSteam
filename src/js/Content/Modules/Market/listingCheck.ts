import type {PriceStep} from "@Content/Modules/Market/MarketBids";
import type {OwnCount} from "@Content/Modules/Market/SellListings";

/** What's for sale of an item, from a saved answer. All amounts are in hundredths. */
export interface SaleBook {
    lowest: number, // 0 when none are for sale
    steps?: PriceStep[], // the first prices with the copies at each
    forSale: number|null, // copies at any price, null when that isn't known
    loadedAt: number
}

/**
 * "cheaperOwn": only copies of the user cost less
 * "maybeSame": nobody asks less, and others may ask the same
 * "maybeOwn": a copy that costs less can be the user's
 * "unsure": a copy of the user costs less, and it isn't known whether others do too
 */
export type ListingState = "outpriced"|"same"|"lowest"|"cheaperOwn"|"maybeSame"|"maybeOwn"|"unsure";

export interface ListingCheck {
    state: ListingState,
    others: number|null, // the lowest listing that's surely somebody else's, null when that isn't known or there is none
    maybeOwn: number|null, // a lower one that can be somebody else's or the user's
    isOtherAccount: boolean, // that one can only be of another account of the user
    isOwnLowest: boolean, // the lowest listing of all is the user's
    book: SaleBook
}

export function isCertain({state}: ListingCheck): boolean {
    return state !== "maybeSame" && state !== "maybeOwn" && state !== "unsure";
}

interface Others {
    price: number, // the lowest listing that's surely somebody else's, Infinity when there is none
    isExact: boolean, // false when they can also be higher
    maybe: {price: number, sure: number, isOtherAccount: boolean}|null // the first lower price that can have one
}

function getOthers({lowest, steps, forSale}: SaleBook, getOwn: (price: number) => OwnCount): Others {
    if (lowest <= 0) {
        return {price: Infinity, isExact: true, maybe: null};
    }
    let maybe: Others["maybe"] = null;
    let copies = 0;
    for (const [price, count] of steps ?? []) {
        const {sure, possible, isOtherAccount} = getOwn(price);
        if (count > possible) {
            return {price, isExact: true, maybe};
        }
        if (count > sure) {
            maybe ??= {price, sure, isOtherAccount};
        }
        copies += count;
    }
    if (steps?.length) {
        return copies === forSale ? {price: Infinity, isExact: true, maybe} : {price: steps[steps.length - 1]![0], isExact: false, maybe};
    }
    const {sure, possible, isOtherAccount} = getOwn(lowest);
    if (possible === 0) {
        return {price: lowest, isExact: true, maybe};
    }
    return forSale !== null && forSale <= sure
        ? {price: Infinity, isExact: true, maybe}
        : {price: lowest, isExact: false, maybe: {price: lowest, sure, isOtherAccount}};
}

/**
 * Whether somebody else sells the same item for less. Copies of the user don't count.
 * @param price What the buyer pays for the listing
 * @param lowestOwn The cheapest copy the user sells now
 * @param getOwn How many copies of the user can be in the saved answer at a price
 */
export default function checkListing(price: number, lowestOwn: number, book: SaleBook, getOwn: (price: number) => OwnCount): ListingCheck {
    const {price: others, isExact, maybe} = getOthers(book, getOwn);
    const isOutpriced = isExact && price > others;
    const result = {
        others: isExact && others !== Infinity ? others : null,
        maybeOwn: maybe && maybe.price < price ? maybe.price : null,
        isOtherAccount: maybe?.isOtherAccount ?? false,
        isOwnLowest: book.lowest > 0 && others > book.lowest,
        book
    };
    const state = ((): ListingState => {
        if (isOutpriced) {
            return "outpriced";
        }
        if (maybe && price > maybe.price) {
            return !book.steps?.length && maybe.sure > 0 ? "unsure" : "maybeOwn";
        }
        if (price > others) {
            return "unsure";
        }
        if (price === others && isExact) {
            return "same";
        }
        if (price === maybe?.price) {
            return "maybeSame";
        }
        return price > lowestOwn ? "cheaperOwn" : "lowest";
    })();
    return {...result, state};
}
