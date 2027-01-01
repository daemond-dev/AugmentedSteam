import {BidsLock} from "@Content/Modules/Market/MarketBids";
import LocalStorage, {type LocalStorageSchema} from "@Core/Storage/LocalStorage";

/**
 * Bids are shown wherever there are some, so those in another currency are put aside until the user is back to it.
 * Other saved prices are left out by their readers.
 */
export default async function keepBidsIn(currency: string): Promise<void> {
    if (await LocalStorage.get("price_currency") === currency) {
        return;
    }
    await navigator.locks.request(BidsLock, async () => {
        const others: LocalStorageSchema["market_bids_others"] = {...await LocalStorage.get("market_bids_others")};
        const {[currency]: returning = {}, ...waiting} = others;
        const bids: LocalStorageSchema["market_bids"] = {};
        for (const [key, entry] of Object.entries(await LocalStorage.get("market_bids") ?? {})) {
            const list = entry.data.currency === currency ? bids : waiting[entry.data.currency] ??= {};
            list[key] = entry;
        }
        await LocalStorage.set("market_bids_others", waiting); // first, so none are lost when this stops halfway
        await LocalStorage.set("market_bids", {...returning, ...bids});
        if ((await LocalStorage.get("sack_listing"))?.data.currency !== currency) {
            await LocalStorage.remove("sack_listing");
        }
    });
    await LocalStorage.set("price_currency", currency);
}
