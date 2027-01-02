import {KeepAge} from "@Content/Modules/Market/age";
import {getSpeedAge} from "@Content/Modules/Market/marketSpeed";
import Currencies from "@Core/Currencies";
import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
import Price from "@Content/Modules/Currency/Price";
import CardPrices from "@Content/Modules/Market/CardPrices";
import MarketPageData from "@Content/Modules/Market/MarketPageData";
import RequestData from "@Content/Modules/Data/RequestData";
import SteamQueue, {type QueueOptions} from "@Content/Modules/Market/SteamQueue";
import LocalStorage from "@Core/Storage/LocalStorage";

const LockName = "as_sold_counts";
const HistoryLockName = "as_sales_history";
const MaxAge = 60 * 60 * 1000;

const Hour = 60 * 60 * 1000;
const Day = 24 * Hour;
const RecentDays = 30;
const UsualDays = 90;
const LastCopies = 5;
export const MinSales = 3; // in 90 days, fewer say little about the price

// A median of 30 or 90 days barely moves in a day, and Steam allows fewer of these requests than of any other

/** Past sales, the count and the median are of the last 30 days */
export interface RecentSales {
    count: number,
    median: number|null, // in hundredths, null without sales, or when the currency isn't sure
    longCount: number, // in 90 days
    expected: number|null, // what the next buyer should pay: also not more than the last few did. Null with too few sales.
    usual?: number|null, // the lower one of the medians of 30 and 90 days, a short rise in price doesn't count. Missing in older saved ones.
    // The ones below are missing in what an older version saved
    trend?: number|null, // the median of 30 days divided by the one of 90 days, 0.8 is a price that fell by a fifth. Null with too few sales.
    sellingDays?: number, // days with at least one sale, of the last 30
    longestGap?: number|null, // days between two sales, the longest in 90 days. Null with fewer than two. The time since the last sale isn't in it, see getLongGap.
    lastSaleAt?: number|null, // time of the newest sale in 90 days, to the hour
    loadedAt?: number, // when the history was loaded
    staleAt?: number // when it should be loaded again, only from getAllRecent
}

type SavedHistory = RecentSales & {currency: string, loadedAt: number};

interface Sale {
    time: number,
    median: number, // price
    count: number
}

/** Under half as many sales a day in the last 30 days as over 90 days */
export function isSellingLess({count, longCount}: Pick<RecentSales, "count"|"longCount">): boolean {
    return count * 2 < longCount / 3;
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

    private static getStaleAt({longCount, loadedAt}: {longCount: number, loadedAt: number}): number {
        return loadedAt + Math.max(Day, getSpeedAge(longCount / UsualDays));
    }

    /** Only for items whose history was loaded, however long ago. Lists show the age, and load the stale ones again when asked to. */
    static async getAllRecent(appid: number): Promise<Record<string, RecentSales>> {
        const now = Date.now();
        const currency = CurrencyManager.storeCurrency;
        const result: Record<string, RecentSales> = {};

        // What an older version saved with the count of 24 hours, that only lasted an hour
        for (const [key, {recent, expiry}] of Object.entries(await LocalStorage.get("sold_counts") ?? {})) {
            const isRecent = expiry > now && (recent?.at === undefined || recent.at > now - MaxAge);
            if (recent?.longCount !== undefined && recent.currency === currency && key.startsWith(`${appid}/`) && isRecent) {
                result[key.slice(`${appid}/`.length)] = {count: recent.count, median: recent.median, longCount: recent.longCount, expected: recent.expected ?? null, usual: recent.usual};
            }
        }

        for (const [key, {currency: savedCurrency, ...history}] of Object.entries(await LocalStorage.get("sales_history") ?? {})) {
            if (savedCurrency === currency && key.startsWith(`${appid}/`) && history.loadedAt > now - KeepAge) {
                result[key.slice(`${appid}/`.length)] = {...history, staleAt: this.getStaleAt(history)};
            }
        }
        return result;
    }

    private static async saveHistory(appid: number, marketHash: string, history: SavedHistory): Promise<void> {
        const now = Date.now();
        await navigator.locks.request(HistoryLockName, async () => {
            const saved = Object.fromEntries(
                Object.entries(await LocalStorage.get("sales_history") ?? {}).filter(([, {loadedAt}]) => loadedAt > now - KeepAge)
            );
            const key = this.getKey(appid, marketHash);
            if ((saved[key]?.loadedAt ?? 0) < history.loadedAt || saved[key]?.currency !== history.currency) {
                saved[key] = history;
                await LocalStorage.set("sales_history", saved);
            }
        });
    }

    /** A market page that's been open for a while can have an older count than what's saved */
    static async save(appid: number, marketHash: string, count: number, loadedAt: number = Date.now()): Promise<void> {
        const now = Date.now();
        const key = this.getKey(appid, marketHash);
        const expiry = loadedAt + MaxAge;
        if (expiry <= now) {
            return;
        }
        await navigator.locks.request(LockName, async () => {
            const counts = Object.fromEntries(
                Object.entries(await LocalStorage.get("sold_counts") ?? {}).filter(([, {expiry}]) => expiry - MaxAge > now - KeepAge)
            );
            if ((counts[key]?.expiry ?? 0) < expiry) {
                const old = counts[key];
                // From an older version. Those don't all say when, they can't be newer than their entry.
                const known = old?.recent && {...old.recent, at: old.recent.at ?? old.expiry - MaxAge};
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

        const currency = CurrencyManager.storeCurrency;
        const {success, volume, lowest_price: lowest} = await RequestData.getJson<{success?: boolean, volume?: string|number, lowest_price?: string}>(url);
        if (!success) {
            throw new Error("Failed to load data");
        }

        const count = Number(String(volume ?? 0).replace(/\D/g, "")); // "1,234", left out when none were sold
        await this.save(appid, marketHash, count);
        const price = Math.round((lowest ? Price.parseFromString(lowest, currency)?.value ?? 0 : 0) * 100);
        if (appid === 753 && price > 0) {
            await CardPrices.save({[marketHash]: price}, currency, Date.now(), {isCached: true}).catch(e => console.error(e));
        }
        return count;
    }

    /**
     * The sales of the last 30 and 90 days as well, for the same one request. Steam only gives them to someone who is signed in.
     * They're saved under their own key. The count of 24 hours stays current for an hour, and also says how often the item sells.
     * @param options.newerThan Ignores what was loaded then or before, also when it isn't stale
     */
    static async loadRecent(appid: number, marketHash: string, {newerThan = 0, ...options}: {newerThan?: number} & QueueOptions = {}): Promise<void> {
        await SteamQueue.run(
            async () => {
                await this.requestHistory(appid, marketHash);
                return {};
            },
            {
                ...options,
                getSaved: async () => {
                    const {loadedAt = 0, staleAt = 0} = (await this.getAllRecent(appid))[marketHash] ?? {};
                    return staleAt > Date.now() && loadedAt > newerThan ? {} : null;
                }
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
        const sales: Sale[] = prices.map(([time, median, count]) => ({
            time: Date.parse(time.replace(": +0", ":00 GMT")), // "Dec 30 2026 22: +0"
            median,
            count: Number(count)
        }));
        await this.saveHistory(appid, marketHash, {...this.summarize(sales, isKnown, now), currency, loadedAt: now});
        await this.save(appid, marketHash, this.count(sales, 1, now), now);
    }

    /**
     * A market page comes with all sales of the item it was opened on, so they need no request.
     * They're saved, the list of booster packs then has them too. What was saved before counts for other items.
     */
    static async getFromPage(appid: number, marketHash: string): Promise<RecentSales|null> {
        const page = await MarketPageData.get<{
            ecurrency?: number,
            prices?: Array<{time: number, price_median: number, purchases: number}>
        }>("pricehistory", appid, marketHash);
        const {ecurrency, prices} = page?.data ?? {};
        if (page && ecurrency && Array.isArray(prices) && CurrencyManager.currencyIdToCode(ecurrency) === CurrencyManager.storeCurrency) {
            const sales = prices.map(({time, price_median, purchases}) => ({time: time * 1000, median: price_median, count: purchases}));
            const history = {...this.summarize(sales, true, page.loadedAt), currency: CurrencyManager.storeCurrency, loadedAt: page.loadedAt};
            await this.saveHistory(appid, marketHash, history).catch(e => console.error(e));
            const saved = (await this.getAllRecent(appid))[marketHash];
            return saved && saved.loadedAt! > history.loadedAt ? saved : history;
        }
        return (await this.getAllRecent(appid))[marketHash] ?? null;
    }

    private static count(sales: Sale[], days: number, now: number): number {
        return sales.reduce((sum, sale) => sale.time > now - days * Day ? sum + sale.count : sum, 0);
    }

    /** @param isKnown Whether the prices are in the user's currency */
    private static summarize(sales: Sale[], isKnown: boolean, now: number): RecentSales {
        const count = (days: number) => this.count(sales, days, now);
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

        // By the hour in the last month, so these are right to the day
        const sold = sales.filter(({time, count}) => time > now - UsualDays * Day && time <= now && count > 0).sort((a, b) => a.time - b.time);
        const days = new Set(sold.filter(({time}) => time > now - RecentDays * Day).map(({time}) => Math.floor(time / Day)));
        const gaps = sold.slice(1).map(({time}, i) => time - sold[i]!.time);
        // The time before the first of them is one too, when the item was sold before that. Only the part in the 90 days counts.
        const start = now - UsualDays * Day;
        if (sold.length > 0 && sales.some(({time, count}) => time <= start && count > 0)) {
            gaps.push(sold[0]!.time - start);
        }

        const longCount = count(UsualDays);
        const median = isKnown ? getMedian(RecentDays) : null;
        const longMedian = isKnown ? getMedian(UsualDays) : null;
        const medians = [median, longMedian, isKnown ? getMedianOf(last) : null].filter(amount => amount !== null);
        const recentCount = count(RecentDays);
        return {
            longCount,
            expected: longCount >= MinSales && medians.length > 0 ? Math.min(...medians) : null,
            count: recentCount,
            median,
            usual: median !== null && longMedian !== null ? Math.min(median, longMedian) : longMedian,
            trend: recentCount >= MinSales && median !== null && longMedian ? Math.round(median / longMedian * 100) / 100 : null,
            sellingDays: Math.min(days.size, RecentDays), // the first and the last day of 30 times 24 hours are both a part
            longestGap: gaps.length > 0 ? Math.round(Math.max(...gaps) / Day) : null,
            lastSaleAt: sold[sold.length - 1]?.time ?? null
        };
    }
}
