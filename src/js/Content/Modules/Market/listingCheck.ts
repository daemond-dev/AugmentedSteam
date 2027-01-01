import type {PriceStep} from "@Content/Modules/Market/MarketBids";

/** What's for sale of an item, from a saved answer. All amounts are in hundredths. */
export interface SaleBook {
    lowest: number, // 0 when none are for sale
    steps?: PriceStep[], // the first prices with the copies at each
    forSale: number|null, // copies at any price, null when that isn't known
    loadedAt: number
}

/**
 * "cheaperOwn": only copies of the user cost less
 * "unsure": a copy of the user costs less, and it isn't known whether others do too
 */
export type ListingState = "outpriced"|"same"|"lowest"|"cheaperOwn"|"unsure";

export interface ListingCheck {
    state: ListingState,
    others: number|null, // the lowest listing of somebody else, null when that isn't known or there is none
    isOwnLowest: boolean, // the lowest listing of all is the user's
    book: SaleBook
}

/**
 * The lowest listing that isn't one of the user's. Infinity when nobody else sells it.
 * @returns isExact is false when it can also be higher
 */
function getOthers({lowest, steps, forSale}: SaleBook, getOwn: (price: number) => number): {price: number, isExact: boolean} {
    if (lowest <= 0) {
        return {price: Infinity, isExact: true};
    }
    let copies = 0;
    for (const [price, count] of steps ?? []) {
        if (count > getOwn(price)) {
            return {price, isExact: true};
        }
        copies += count;
    }
    if (steps?.length) {
        return copies === forSale ? {price: Infinity, isExact: true} : {price: steps[steps.length - 1]![0], isExact: false};
    }
    const own = getOwn(lowest);
    if (own === 0) {
        return {price: lowest, isExact: true};
    }
    return forSale !== null && forSale <= own ? {price: Infinity, isExact: true} : {price: lowest, isExact: false};
}

/**
 * Whether somebody else sells the same item for less. Copies of the user don't count.
 * @param price What the buyer pays for the listing
 * @param lowestOwn The cheapest copy the user sells now
 * @param getOwn How many copies of the user can be in the saved answer at a price
 */
export default function checkListing(price: number, lowestOwn: number, book: SaleBook, getOwn: (price: number) => number): ListingCheck {
    const others = getOthers(book, getOwn);
    const result = {
        others: others.isExact && others.price !== Infinity ? others.price : null,
        isOwnLowest: book.lowest > 0 && others.price > book.lowest,
        book
    };
    if (price > others.price) {
        return {...result, state: others.isExact ? "outpriced" : "unsure"};
    }
    if (price === others.price && others.isExact) {
        return {...result, state: "same"};
    }
    return {...result, state: price > lowestOwn ? "cheaperOwn" : "lowest"};
}
