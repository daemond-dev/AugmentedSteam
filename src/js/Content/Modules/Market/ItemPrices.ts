import {type InventoryItem, ItemType} from "@Background/Modules/Inventory/_types";
import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
import Price from "@Content/Modules/Currency/Price";
import {SackHash} from "@Content/Modules/Market/GemCosts";
import MarketBids from "@Content/Modules/Market/MarketBids";
import MarketSearch, {ResultsPerPage, type TMarketSearchAsset} from "@Content/Modules/Market/MarketSearch";
import LocalStorage from "@Core/Storage/LocalStorage";

const LockName = "as_item_prices";
const MaxAge = 60 * 60 * 1000;
const GamesPerSearch = 6;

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

    /**
     * Prices are saved after every request, so nothing is lost when it's stopped or fails
     * @param onprogress Called before each request with the number of it, and of all of them as far as that's known
     */
    static async load(
        items: InventoryItem[],
        setSizes: Map<number, number>,
        signal: AbortSignal,
        onprogress: (request: number, total: number, prices: ItemPriceMap) => void
    ): Promise<ItemPriceMap> {
        const batches = this.getBatches(items);
        const requests = batches.map(batch => this.estimateBatch(batch, setSizes));
        const sack = items.find(item => item.hash === SackHash);
        const prices: ItemPriceMap = {};
        let request = 0;

        const nextRequest = () => {
            request++;
            onprogress(request, requests.reduce((sum, n) => sum + n, sack ? 1 : 0), prices);
        };

        if (sack && !signal.aborted) {
            nextRequest();
            const {lowestListing} = await MarketBids.getSavedOrFetch(753, SackHash);
            prices[SackHash] = lowestListing > 0 ? lowestListing / 100 : null;
            await this.save({[SackHash]: prices[SackHash]});
        }

        for (const [index, batch] of batches.entries()) {
            const found: Set<string> = new Set();
            let start = 0;
            let total = 0;
            do {
                if (signal.aborted) {
                    return prices;
                }
                nextRequest();

                const page = await MarketSearch.loadPage(batch, start);
                if (page.results.length === 0) {
                    break;
                }

                const pagePrices = this.parse(page.results);
                await this.save(pagePrices);
                Object.assign(prices, pagePrices);

                page.results.forEach(({strHash}) => found.add(strHash));
                start += page.results.length;
                total = page.total;
                requests[index] = Math.max(1, Math.ceil(total / ResultsPerPage));
            } while (start < total);

            // Listings can move to another page between two requests. Without all of them, an item could be for sale after all.
            if (found.size >= total) {
                const missing = Object.fromEntries(batch.items
                    .filter(({hash}) => !(hash in prices))
                    .map(({hash}) => [hash, null]));
                await this.save(missing);
                Object.assign(prices, missing);
            }
        }
        return prices;
    }
}
