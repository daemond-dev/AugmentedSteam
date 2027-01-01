import MarketBids, {ItemNotFoundError} from "@Content/Modules/Market/MarketBids";
import {BulkDelay} from "@Content/Modules/Market/SteamQueue";

export interface BookItem {
    appid: number,
    marketHash: string,
    currency: string,
    newerThan?: number // an answer from then or before can't tell, even when it's less than an hour old
}

export function getBookKey({appid, marketHash}: Pick<BookItem, "appid"|"marketHash">): string {
    return `${appid}/${marketHash}`;
}

/**
 * The highest bid and the lowest listing of each item, one request for each. Ones from the last hour are used again.
 * @param onrequest Called before each of them
 * @param onloaded Called after each of them, everything up to there is saved. Gets the keys of items that Steam has no
 * prices for in this currency, asking again changes nothing for those.
 */
export default async function loadBooks(
    items: BookItem[],
    signal: AbortSignal,
    onrequest: (request: number) => void,
    onloaded: (useless: string[]) => Promise<void>
): Promise<void> {
    for (const [i, item] of items.entries()) {
        signal.throwIfAborted();
        onrequest(i + 1);
        const {appid, marketHash, currency, newerThan} = item;
        let isUseless = false;
        try {
            const bid = await MarketBids.getSavedOrFetch(appid, marketHash, undefined, {currency, newerThan, delay: BulkDelay, signal});
            isUseless = bid.currency !== currency;
        } catch (e) {
            if (!(e instanceof ItemNotFoundError)) {
                throw e;
            }
            isUseless = true;
        }
        await onloaded(isUseless ? [getBookKey(item)] : []);
    }
}
