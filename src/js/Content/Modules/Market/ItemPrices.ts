import {type InventoryItem, ItemType} from "@Background/Modules/Inventory/_types";
import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
import Price from "@Content/Modules/Currency/Price";
import GemCosts, {SackHash} from "@Content/Modules/Market/GemCosts";
import MarketSearch, {ResultsPerPage, type TMarketSearchAsset} from "@Content/Modules/Market/MarketSearch";
import LocalStorage from "@Core/Storage/LocalStorage";

const LockName = "as_item_prices";
const MaxAge = 60 * 60 * 1000;
const GamesPerSearch = 6;
export const PacksPerSearch = 30; // one for each game, so they fit on one page

// How many listings a game usually has, only used to say how many requests it will take
const UsualSetSize = 8;
const UsualListings: Record<string, number> = {
    [ItemType.BoosterPack]: 1
};
const UsualOtherListings = 5;

export type ItemPriceMap = Record<string, number|null>; // null when none are for sale

interface Batch {
    items: InventoryItem[],
    appids: number[],
    types: string[]
}

/** By game. A renamed game's pack keeps its old name on the market, so the names aren't compared */
export function getPackPrices(prices: ItemPriceMap): Map<number, {hash: string, value: number|null}> {
    const result: Map<number, {hash: string, value: number|null}> = new Map();
    for (const [hash, value] of Object.entries(prices)) {
        const appid = parseInt(hash);
        if (hash.endsWith(" Booster Pack") && (value !== null || !result.has(appid))) {
            result.set(appid, {hash, value});
        }
    }
    return result;
}

/** Lowest listing of the user's items, saved for an hour. Several games share a request. */
export default class ItemPrices {

    static async getSaved(): Promise<ItemPriceMap> {
        const now = Date.now();
        const currency = CurrencyManager.storeCurrency;
        const result: ItemPriceMap = {};
        for (const [hash, saved] of Object.entries(await LocalStorage.get("item_prices") ?? {})) {
            if (saved.expiry > now && saved.currency === currency) {
                result[hash] = saved.value;
            }
        }
        return result;
    }

    private static async save(prices: ItemPriceMap): Promise<void> {
        const now = Date.now();
        const currency = CurrencyManager.storeCurrency;
        await navigator.locks.request(LockName, async () => {
            const saved = Object.fromEntries(
                Object.entries(await LocalStorage.get("item_prices") ?? {}).filter(([, {expiry}]) => expiry > now)
            );
            for (const [hash, value] of Object.entries(prices)) {
                saved[hash] = {value, currency, expiry: now + MaxAge};
            }
            await LocalStorage.set("item_prices", saved);
        });
    }

    private static parse(assets: TMarketSearchAsset[]): ItemPriceMap {
        const currency = CurrencyManager.storeCurrency;
        const result: ItemPriceMap = {};
        for (const {strHash, strMinSellSubtotal, eCurrency} of assets) {
            if (CurrencyManager.currencyIdToCode(eCurrency) !== currency) {
                throw new Error(`Prices aren't in ${currency}`);
            }
            const price = Price.parseFromString(strMinSellSubtotal, currency);
            if (price && price.value > 0) {
                result[strHash] = price.value;
            }
        }
        return result;
    }

    /** Badge pages load the same prices */
    static async saveFromSearch(assets: TMarketSearchAsset[]): Promise<void> {
        await this.save(this.parse(assets));
    }

    /** Games with the same types of items go together, so nothing is loaded that the user doesn't have */
    private static getBatches(items: InventoryItem[]): Batch[] {
        const games: Map<number, InventoryItem[]> = new Map();
        for (const item of items) {
            if (item.hash !== SackHash && item.type) {
                games.set(item.appid, [...games.get(item.appid) ?? [], item]);
            }
        }

        const batches: Batch[] = [];
        const open: Map<string, Batch> = new Map();
        for (const [appid, gameItems] of games) {
            const types = Array.from(new Set(gameItems.map(item => item.type))).sort();
            const key = types.join();

            let batch = open.get(key);
            if (!batch || batch.appids.length === GamesPerSearch) {
                batch = {items: [], appids: [], types};
                open.set(key, batch);
                batches.push(batch);
            }
            batch.appids.push(appid);
            batch.items.push(...gameItems);
        }
        return batches;
    }

    private static estimateBatch({appids, types}: Batch, setSizes: Map<number, number>): number {
        let listings = 0;
        for (const appid of appids) {
            for (const type of types) {
                listings += type === ItemType.TradingCard
                    ? (setSizes.get(appid) ?? UsualSetSize) * 2 // normal and foil
                    : UsualListings[type] ?? UsualOtherListings;
            }
        }
        return Math.ceil(listings / ResultsPerPage);
    }

    static estimateRequests(items: InventoryItem[], setSizes: Map<number, number>): number {
        const hasSack = items.some(item => item.hash === SackHash);
        return this.getBatches(items).reduce((sum, batch) => sum + this.estimateBatch(batch, setSizes), hasSack ? 1 : 0);
    }

    /** Lowest listings of the booster packs of up to 30 games, in one request */
    static async loadPacks(packs: Array<{appid: number, hash: string}>, delay: number, signal: AbortSignal): Promise<void> {
        let isSaved = false;
        const search = {appids: packs.map(({appid}) => appid), types: [ItemType.BoosterPack]};
        const {total, results} = await MarketSearch.loadPage(search, 0, {
            delay,
            signal,
            getSaved: async () => {
                const saved = getPackPrices(await this.getSaved());
                isSaved = packs.every(({appid}) => saved.has(appid));
                return isSaved ? {total: 0, results: []} : null;
            }
        });
        if (isSaved) {
            return; // another tab loaded them
        }

        const prices = this.parse(results);
        if (results.length >= total) {
            const found = getPackPrices(prices);
            for (const {appid, hash} of packs) {
                if (!found.has(appid)) {
                    prices[hash] = null;
                }
            }
        }
        await this.save(prices);
    }

    /**
     * Prices are saved after every request, so nothing is lost when it's stopped or fails
     * @param onprogress Called before each request with the number of it, and of all of them as far as that's known
     */
    static async load(
        items: InventoryItem[],
        setSizes: Map<number, number>,
        signal: AbortSignal,
        onprogress: (request: number, total: number, prices: ItemPriceMap) => void
    ): Promise<void> {
        const batches = this.getBatches(items);
        const requests = batches.map(batch => this.estimateBatch(batch, setSizes));
        const sack = items.find(item => item.hash === SackHash);
        const prices: ItemPriceMap = {};
        let request = 0;

        const nextRequest = () => {
            request++;
            onprogress(request, requests.reduce((sum, n) => sum + n, sack ? 1 : 0), prices);
        };

        for (const [index, batch] of batches.entries()) {
            const found: Set<string> = new Set();
            let isSaved = false;
            let start = 0;
            let total = 0;
            let hasMore = false;
            do {
                if (signal.aborted) {
                    return;
                }
                nextRequest();

                const page = await MarketSearch.loadPage(batch, start, {
                    signal,
                    getSaved: async () => {
                        const saved = await this.getSaved();
                        isSaved = batch.items.every(({hash}) => hash in saved);
                        return isSaved ? {total: 0, results: []} : null;
                    }
                });
                if (isSaved) {
                    break; // another tab loaded them
                }

                // Listings can sell between two pages, which moves the next ones up and past the page that's loaded.
                // With the highest total the skipped ones count as not found.
                total = Math.max(total, page.total);
                if (page.results.length === 0) {
                    break;
                }

                const pagePrices = this.parse(page.results);
                await this.save(pagePrices);
                Object.assign(prices, pagePrices);

                page.results.forEach(({strHash}) => found.add(strHash));
                start += page.results.length;
                hasMore = start < page.total;
                requests[index] = Math.max(1, Math.ceil(total / ResultsPerPage));
            } while (hasMore);

            if (!isSaved && found.size >= total) {
                const missing = Object.fromEntries(batch.items
                    .filter(({hash}) => !(hash in prices))
                    .map(({hash}) => [hash, null]));
                await this.save(missing);
                Object.assign(prices, missing);
            }
        }

        // Last, so that a failure doesn't hold up the games
        if (sack && !signal.aborted) {
            nextRequest();
            const {lowestListing, currency} = await GemCosts.getSack();
            if (currency !== CurrencyManager.storeCurrency) {
                throw new Error(`The gem price isn't in ${CurrencyManager.storeCurrency}`);
            }
            await this.save({[SackHash]: lowestListing > 0 ? lowestListing / 100 : null});
        }
    }
}
