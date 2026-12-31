import LocalStorage from "@Core/Storage/LocalStorage";

/** Bids are shown wherever there are some, so those of an account with another currency have to go. Other saved prices are left out by their readers. */
export default async function keepBidsIn(currency: string): Promise<void> {
    if (await LocalStorage.get("price_currency") === currency) {
        return;
    }
    const saved = await LocalStorage.get("market_bids");
    if (saved) {
        await LocalStorage.set("market_bids", Object.fromEntries(
            Object.entries(saved).filter(([, {data}]) => data.currency === currency)
        ));
    }
    await LocalStorage.set("price_currency", currency);
}
