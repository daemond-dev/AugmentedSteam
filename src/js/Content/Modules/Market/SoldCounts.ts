import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
import RequestData from "@Content/Modules/Data/RequestData";
import SteamQueue from "@Content/Modules/Market/SteamQueue";
import LocalStorage from "@Core/Storage/LocalStorage";

const MaxAge = 60 * 60 * 1000;

/** How many of a market item were sold in the last 24 hours. One request per item, saved for an hour. */
export default class SoldCounts {

    private static getKey(appid: number, marketHash: string): string {
        return `${appid}/${marketHash}`;
    }

    static async getSaved(appid: number, marketHash: string): Promise<number|null> {
        const saved = (await LocalStorage.get("sold_counts"))?.[this.getKey(appid, marketHash)];
        return saved && saved.expiry > Date.now() ? saved.data : null;
    }

    static async getAllSaved(appid: number): Promise<Record<string, number>> {
        const now = Date.now();
        const result: Record<string, number> = {};
        for (const [key, {data, expiry}] of Object.entries(await LocalStorage.get("sold_counts") ?? {})) {
            if (key.startsWith(`${appid}/`) && expiry > now) {
                result[key.slice(`${appid}/`.length)] = data;
            }
        }
        return result;
    }

    static async save(appid: number, marketHash: string, count: number, loadedAt: number = Date.now()): Promise<void> {
        const now = Date.now();
        const counts = Object.fromEntries(
            Object.entries(await LocalStorage.get("sold_counts") ?? {}).filter(([, {expiry}]) => expiry > now)
        );
        counts[this.getKey(appid, marketHash)] = {data: count, expiry: loadedAt + MaxAge};
        await LocalStorage.set("sold_counts", counts);
    }

    static async getSavedOrFetch(
        appid: number,
        marketHash: string,
        country: string,
        options: {delay?: number, signal?: AbortSignal} = {}
    ): Promise<number> {
        const {count} = await SteamQueue.run(
            async () => ({count: await this.request(appid, marketHash, country)}),
            {
                ...options,
                getSaved: async () => {
                    const count = await this.getSaved(appid, marketHash);
                    return count === null ? null : {count};
                }
            }
        );
        return count;
    }

    private static async request(appid: number, marketHash: string, country: string): Promise<number> {
        const url = new URL("https://steamcommunity.com/market/priceoverview/");
        url.searchParams.set("appid", String(appid));
        url.searchParams.set("country", country);
        url.searchParams.set("currency", String(CurrencyManager.getCurrencyInfo(CurrencyManager.storeCurrency).id));
        url.searchParams.set("market_hash_name", marketHash);

        const {success, volume} = await RequestData.getJson<{success?: boolean, volume?: string|number}>(url);
        if (!success) {
            throw new Error("Failed to load data");
        }

        const count = Number(String(volume ?? 0).replace(/\D/g, "")); // "1,234", left out when none were sold
        await this.save(appid, marketHash, count);
        return count;
    }
}
