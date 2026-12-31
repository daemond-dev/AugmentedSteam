import Currencies from "@Core/Currencies";
import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
import RequestData from "@Content/Modules/Data/RequestData";
import SteamQueue from "@Content/Modules/Market/SteamQueue";
import LocalStorage from "@Core/Storage/LocalStorage";

const LockName = "as_sold_counts";
const MaxAge = 60 * 60 * 1000;

const Hour = 60 * 60 * 1000;
const Day = 24 * Hour;
const RecentDays = 30;
const UsualDays = 90;
const LastCopies = 5;
export const MinSales = 3; // in 90 days, fewer say little about the price

/** Past sales, the count and the median are of the last 30 days */
export interface RecentSales {
    count: number,
    median: number|null, // in hundredths, null without sales, or when the currency isn't sure
    longCount: number, // in 90 days
    expected: number|null, // what the next buyer should pay: also not more than the last few did. Null with too few sales.
    usual?: number|null // the lower one of the medians of 30 and 90 days, a short rise in price doesn't count. Missing in older saved ones.
}

interface SavedRecentSales extends RecentSales {
    currency: string,
    at?: number // when the history was loaded
}

interface PriceHistory {
    success?: boolean,
    price_prefix?: string,
    price_suffix?: string,
    prices?: Array<[time: string, median: number, count: string]> // by the hour in the last month, by the day before that
}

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

    /** Only for items whose history was loaded */
    static async getAllRecent(appid: number): Promise<Record<string, RecentSales>> {
        const now = Date.now();
        const currency = CurrencyManager.storeCurrency;
        const result: Record<string, RecentSales> = {};
        for (const [key, {recent, expiry}] of Object.entries(await LocalStorage.get("sold_counts") ?? {})) {
            // Older saved ones have no count of 90 days
            // A newer count of 24 hours keeps the entry, the history still gets old
            const isRecent = expiry > now && (recent?.at === undefined || recent.at > now - MaxAge);
            if (recent?.longCount !== undefined && recent.currency === currency && key.startsWith(`${appid}/`) && isRecent) {
                result[key.slice(`${appid}/`.length)] = {count: recent.count, median: recent.median, longCount: recent.longCount, expected: recent.expected ?? null, usual: recent.usual};
            }
        }
        return result;
    }

    /** A market page that's been open for a while can have an older count than what's saved */
    static async save(appid: number, marketHash: string, count: number, loadedAt: number = Date.now(), recent?: SavedRecentSales): Promise<void> {
        const now = Date.now();
        const key = this.getKey(appid, marketHash);
        const expiry = loadedAt + MaxAge;
        if (expiry <= now) {
            return;
        }
        await navigator.locks.request(LockName, async () => {
            const counts = Object.fromEntries(
                Object.entries(await LocalStorage.get("sold_counts") ?? {}).filter(([, {expiry}]) => expiry > now)
            );
            if ((counts[key]?.expiry ?? 0) < expiry) {
                const old = counts[key];
                // Only comes with the history. Older saved ones don't say when, they can't be newer than their entry.
                const known = recent ? {...recent, at: loadedAt} : old?.recent && {...old.recent, at: old.recent.at ?? old.expiry - MaxAge};
                counts[key] = {data: count, expiry, ...known ? {recent: known} : {}};
                await LocalStorage.set("sold_counts", counts);
            }
        });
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

    /** The sales of the last 30 days as well, for the same one request. Steam only gives them to someone who is signed in. */
    static async loadRecent(appid: number, marketHash: string, options: {delay?: number, signal?: AbortSignal} = {}): Promise<void> {
        await SteamQueue.run(
            async () => {
                await this.requestHistory(appid, marketHash);
                return {};
            },
            {
                ...options,
                getSaved: async () => (await this.getAllRecent(appid))[marketHash] ? {} : null
            }
        );
    }

    private static async requestHistory(appid: number, marketHash: string): Promise<void> {
        const url = new URL("https://steamcommunity.com/market/pricehistory/");
        url.searchParams.set("appid", String(appid));
        url.searchParams.set("market_hash_name", marketHash);

        const {success, prices, price_prefix: prefix, price_suffix: suffix} = await RequestData.getJson<PriceHistory>(url);
        if (!success || !Array.isArray(prices)) {
            throw new Error("Failed to load data");
        }

        // The currency isn't named. It should be the one of the user's wallet, prices with another sign are left out.
        const currency = CurrencyManager.storeCurrency;
        const info = Currencies.find(({abbr}) => abbr === currency);
        const symbol = info?.symbol ?? info?.format.symbolFormat; // the yuan only has the second one
        const isKnown = (prefix || suffix || "").trim() === symbol?.trim();

        const now = Date.now();
        const sales = prices.map(([time, median, count]) => ({
            time: Date.parse(time.replace(": +0", ":00 GMT")), // "Dec 30 2026 22: +0"
            median,
            count: Number(count)
        }));
        const count = (days: number) => sales.reduce((sum, sale) => sale.time > now - days * Day ? sum + sale.count : sum, 0);
        const getMedianOf = (part: typeof sales): number|null => {
            const total = part.reduce((sum, sale) => sum + sale.count, 0);
            let seen = 0;
            for (const sale of [...part].sort((a, b) => a.median - b.median)) {
                seen += sale.count;
                if (seen * 2 >= total) {
                    return Math.round(sale.median * 100);
                }
            }
            return null;
        };
        const getMedian = (days: number) => getMedianOf(sales.filter(({time}) => time > now - days * Day));

        const last: typeof sales = [];
        let missing = LastCopies;
        for (const sale of sales.filter(({time}) => time > now - UsualDays * Day).sort((a, b) => b.time - a.time)) {
            if (missing <= 0) {
                break;
            }
            last.push({...sale, count: Math.min(sale.count, missing)});
            missing -= sale.count;
        }

        const longCount = count(UsualDays);
        const median = isKnown ? getMedian(RecentDays) : null;
        const longMedian = isKnown ? getMedian(UsualDays) : null;
        const medians = [median, longMedian, isKnown ? getMedianOf(last) : null].filter(amount => amount !== null);
        await this.save(appid, marketHash, count(1), now, {
            longCount,
            expected: longCount >= MinSales && medians.length > 0 ? Math.min(...medians) : null,
            count: count(RecentDays),
            median,
            usual: median !== null && longMedian !== null ? Math.min(median, longMedian) : longMedian,
            currency
        });
    }
}
