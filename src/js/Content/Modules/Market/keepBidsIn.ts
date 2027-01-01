import {BidsLock} from "@Content/Modules/Market/MarketBids";
import LocalStorage from "@Core/Storage/LocalStorage";

/** Bids are shown wherever there are some, so those of an account with another currency have to go. Other saved prices are left out by their readers. */
export default async function keepBidsIn(currency: string): Promise<void> {
    if (await LocalStorage.get("price_currency") === currency) {
        return;
    }
    await navigator.locks.request(BidsLock, async () => {
        const saved = await LocalStorage.get("market_bids");
        if (saved) {
            await LocalStorage.set("market_bids", Object.fromEntries(
                Object.entries(saved).filter(([, {data}]) => data.currency === currency)
            ));
        }
        if ((await LocalStorage.get("sack_listing"))?.data.currency !== currency) {
            await LocalStorage.remove("sack_listing");
        }
    });
    await LocalStorage.set("price_currency", currency);
}
