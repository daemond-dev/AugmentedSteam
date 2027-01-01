import {KeepAge} from "@Content/Modules/Market/age";
import {getStaleAges} from "@Content/Modules/Market/marketSpeed";
import GameMarkets from "@Content/Modules/Market/GameMarkets";
import {type InventoryItem, ItemType} from "@Background/Modules/Inventory/_types";
import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
import Price from "@Content/Modules/Currency/Price";
import CardPrices from "@Content/Modules/Market/CardPrices";
import CardValues, {type CardPages, type FoundCard} from "@Content/Modules/Market/CardValues";
import {SackHash} from "@Content/Modules/Market/GemCosts";
import MarketBids from "@Content/Modules/Market/MarketBids";
import MarketSearch, {MaxResultsPerPage} from "@Content/Modules/Market/MarketSearch";
import {BulkDelay, type QueueOptions} from "@Content/Modules/Market/SteamQueue";
import LocalStorage from "@Core/Storage/LocalStorage";

const LockName = "as_item_prices";
const MaxAge = 60 * 60 * 1000;
const GamesPerSearch = 60; // keeps the address short
export const PacksPerSearch = GamesPerSearch; // one for each game, so they fit on one page

// How many listings a game usually has, only used to say how many requests it will take
const UsualSetSize = 8;
const UsualListings: Record<string, number> = {
    [ItemType.BoosterPack]: 1
};
const UsualOtherListings = 5;

export type ItemPriceMap = Record<string, number|null>; // null when none are for sale

/** One search: the games that have one type of item, as many as fit in a page of results */
export interface PriceSearch {
    hashes: string[], // the user's items it has the prices of
    appids: number[],
    types: string[],
    isFoil?: boolean, // for cards, which have a search for each border
    listings: number // how many results to expect
}

export interface PackPrice {
    hash: string,
    value: number|null, // null when none are for sale
    forSale: number|null, // null when that's not known
    loadedAt?: number, // only from getKeptPacks, like the next one
    staleAt?: number // when it should be loaded again
}

export interface KeptPrice {
    value: number|null, // null when none were for sale
    forSale: number|null, // null when that's not known
    loadedAt: number,
    staleAt: number // when it should be loaded again
}

function isPack(hash: string): boolean {
    return hash.endsWith(" Booster Pack");
}

/**
 * Lowest listing of the user's items. Several games share a request. They count as current for an hour and stay saved until newer ones come.
 * Every method except getKept and getKeptPacks leaves out what's older than an hour.
 */
export default class ItemPrices {

    /** From a search, or from the item's own order book when that's newer */
    static async getSaved(): Promise<ItemPriceMap> {
        const now = Date.now();
        const currency = CurrencyManager.storeCurrency;
        const result: ItemPriceMap = {};
        const times: Record<string, number> = {};
        for (const [hash, {value, loadedAt}] of Object.entries(await this.getKept())) {
            if (loadedAt + MaxAge > now) {
                result[hash] = value;
                times[hash] = loadedAt;
            }
        }
        for (const [hash, bid] of Object.entries(await MarketBids.getAllKept(753))) {
            if (bid.currency === currency && bid.loadedAt + MaxAge > now && bid.loadedAt > (times[hash] ?? 0)) {
                result[hash] = bid.lowestListing > 0 ? bid.lowestListing / 100 : null;
            }
        }
        return result;
    }

    /**
     * By market hash, also the ones that are too old to count as current. Only for lists that show the age.
     * Packs, badges and the Boosters page load the normal cards of whole games with the same search, see CardValues.
     */
    static async getKept(): Promise<Record<string, KeptPrice>> {
        const oldest = Date.now() - KeepAge;
        const currency = CurrencyManager.storeCurrency;
        const result: Record<string, KeptPrice> = {};
        const [prices, games, sack, getStaleAge] = await Promise.all([
            LocalStorage.get("item_prices"), CardValues.getKept(), MarketBids.getKeptSack(), getStaleAges(753)
        ]);
        for (const [hash, saved] of Object.entries(prices ?? {})) {
            const loadedAt = saved.expiry - MaxAge;
            if (loadedAt > oldest && saved.currency === currency) {
                result[hash] = {value: saved.value, forSale: saved.value === null ? 0 : saved.forSale ?? null, loadedAt, staleAt: loadedAt + getStaleAge(hash)};
            }
        }
        for (const {cards, loadedAt} of games.values()) {
            for (const {hash, price, forSale} of cards) {
                if (loadedAt > (result[hash]?.loadedAt ?? 0)) {
                    result[hash] = {value: price / 100, forSale: forSale ?? null, loadedAt, staleAt: loadedAt + getStaleAge(hash)};
                }
            }
        }
        // The bid it came with is gone, so it isn't with the other bids anymore
        if (sack?.isBidGone && sack.currency === currency && sack.loadedAt > (result[SackHash]?.loadedAt ?? 0)) {
            const isListed = sack.lowestListing > 0;
            result[SackHash] = {
                value: isListed ? sack.lowestListing / 100 : null,
                forSale: isListed ? sack.forSale ?? null : 0,
                loadedAt: sack.loadedAt,
                staleAt: sack.staleAt
            };
        }
        return result;
    }

    /** By game. A renamed game's pack keeps its old name on the market, so the names aren't compared */
    static async getSavedPacks(): Promise<Map<number, PackPrice>> {
        const now = Date.now();
        const currency = CurrencyManager.storeCurrency;
        const result: Map<number, PackPrice> = new Map();
        for (const [hash, saved] of Object.entries(await LocalStorage.get("item_prices") ?? {})) {
            const appid = parseInt(hash);
            if (isPack(hash) && saved.expiry > now && saved.currency === currency && (saved.value !== null || !result.has(appid))) {
                result.set(appid, {hash, value: saved.value, forSale: saved.value === null ? 0 : saved.forSale ?? null});
            }
        }
        return result;
    }

    /**
     * By game, also the ones that are too old to count as current, each with the time it was loaded.
     * Only for lists that show the age. The newest answer counts. The name is the one a pack was last for sale under,
     * a later search that found none only knows the name the game has now.
     */
    static async getKeptPacks(): Promise<Map<number, PackPrice>> {
        const oldest = Date.now() - KeepAge;
        const currency = CurrencyManager.storeCurrency;
        const getStaleAge = await getStaleAges(753);
        const newest: Map<number, PackPrice> = new Map();
        const listed: Map<number, PackPrice> = new Map();
        for (const [hash, saved] of Object.entries(await LocalStorage.get("item_prices") ?? {})) {
            const loadedAt = saved.expiry - MaxAge;
            if (!isPack(hash) || loadedAt <= oldest || saved.currency !== currency) {
                continue;
            }
            const appid = parseInt(hash);
            const pack = {hash, value: saved.value, forSale: saved.value === null ? 0 : saved.forSale ?? null, loadedAt, staleAt: loadedAt + getStaleAge(hash)};
            const isNewer = (known: PackPrice|undefined) => !known || loadedAt > known.loadedAt!;
            if (isNewer(newest.get(appid)) || (loadedAt === newest.get(appid)!.loadedAt && saved.value !== null)) {
                newest.set(appid, pack);
            }
            if (saved.value !== null && isNewer(listed.get(appid))) {
                listed.set(appid, pack);
            }
        }
        return new Map(Array.from(newest, ([appid, pack]) => [appid, {...pack, hash: listed.get(appid)?.hash ?? pack.hash}]));
    }

    private static async save(prices: ItemPriceMap, assets: FoundCard[] = [], expiry: number = Date.now() + MaxAge): Promise<void> {
        const now = Date.now();
        const currency = CurrencyManager.storeCurrency;
        const counts = new Map(assets.map(({strHash, cSellOrders}) => [strHash, cSellOrders]));
        await navigator.locks.request(LockName, async () => {
            const saved = Object.fromEntries(
                Object.entries(await LocalStorage.get("item_prices") ?? {}).filter(([, {expiry}]) => expiry - MaxAge > now - KeepAge)
            );
            for (const [hash, value] of Object.entries(prices)) {
                const known = saved[hash];
                if (known && known.currency === currency && known.expiry > expiry) {
                    continue; // a page the browser kept can be older than what's saved
                }
                const forSale = counts.get(hash);
                saved[hash] = {value, currency, expiry, ...forSale === undefined ? {} : {forSale}};
            }
            await LocalStorage.set("item_prices", saved);
        });
        await CardPrices.save(
            Object.fromEntries(Object.entries(prices).map(([hash, value]) => [hash, value === null ? null : Math.round(value * 100)])),
            currency, expiry - MaxAge
        );

        await MarketBids.forgetMissing(753, assets.map(({strHash}) => strHash));

        // Anything that's for sale can be sold
        await GameMarkets.save(assets.map(({strHash}) => parseInt(strHash)).filter(appid => appid > 0), true);
    }

    private static parse(assets: FoundCard[]): ItemPriceMap {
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

    /** Badge pages load the same prices, and Steam's own search page */
    static async saveFromSearch(assets: FoundCard[], loadedAt: number = Date.now()): Promise<void> {
        await this.save(this.parse(assets), assets, loadedAt + MaxAge);
    }

    /**
     * A search for each type of item, and for each border of cards, so nothing is loaded that the user doesn't have.
     * Games share a search until their listings fill a page. That's 100 packs, or the normal cards of about 12 games.
     */
    static getSearches(items: InventoryItem[], setSizes: Map<number, number>): PriceSearch[] {
        const batches: PriceSearch[] = [];
        const open: Map<string, PriceSearch> = new Map(); // the one of each search that still has room
        const byGame: Map<string, PriceSearch> = new Map();
        for (const item of items) {
            if (item.hash === SackHash || !item.type) {
                continue;
            }

            const isCard = item.type === ItemType.TradingCard;
            const key = isCard ? `${item.type}/${item.isFoil}` : item.type;
            const gameKey = `${key}/${item.appid}`;

            let batch = byGame.get(gameKey);
            if (!batch) {
                const listings = isCard
                    ? setSizes.get(item.appid) ?? UsualSetSize
                    : UsualListings[item.type] ?? UsualOtherListings;
                batch = open.get(key);
                if (!batch || batch.appids.length === GamesPerSearch || batch.listings + listings > MaxResultsPerPage) {
                    batch = {hashes: [], appids: [], types: [item.type], ...isCard ? {isFoil: item.isFoil} : {}, listings: 0};
                    open.set(key, batch);
                    batches.push(batch);
                }
                batch.appids.push(item.appid);
                batch.listings += listings;
                byGame.set(gameKey, batch);
            }
            batch.hashes.push(item.hash);
        }
        return batches;
    }

    /** How many requests it likely takes */
    static estimate({listings}: PriceSearch): number {
        return Math.max(1, Math.ceil(listings / MaxResultsPerPage));
    }

    static estimateRequests(items: InventoryItem[], setSizes: Map<number, number>): number {
        const hasSack = items.some(item => item.hash === SackHash);
        return this.getSearches(items, setSizes).reduce((sum, search) => sum + this.estimate(search), hasSack ? 1 : 0);
    }

    /** Lowest listings of the booster packs of up to PacksPerSearch games, in one request */
    static async loadPacks(packs: Array<{appid: number, hash: string}>, options: QueueOptions): Promise<void> {
        let isSaved = false;
        const search = {appids: packs.map(({appid}) => appid), types: [ItemType.BoosterPack], count: MaxResultsPerPage};
        const {total, results} = await MarketSearch.loadPage(search, 0, {
            ...options,
            getSaved: async () => {
                const saved = await this.getSavedPacks();
                isSaved = packs.every(({appid}) => saved.has(appid));
                return isSaved ? {total: 0, results: []} : null;
            }
        });
        if (isSaved) {
            return; // another tab loaded them
        }

        const prices = this.parse(results);
        if (results.length >= total) {
            const found = new Set(Object.keys(prices).filter(isPack).map(hash => parseInt(hash)));
            for (const {appid, hash} of packs) {
                if (!found.has(appid)) {
                    prices[hash] = null;
                }
            }
        }
        await this.save(prices, results);
    }

    /**
     * One request at most. What it finds is saved right away, so nothing is lost when the next one never comes.
     * @param pages What the call before it returned
     * @returns what's found so far when there's more, null when this search is done
     */
    static async loadPage({hashes, appids, types, isFoil}: PriceSearch, pages: CardPages|null, options: QueueOptions): Promise<CardPages|null> {
        let isSaved = false;
        const before = pages?.results ?? [];
        const page = await MarketSearch.loadPage({appids, types, isFoil, count: MaxResultsPerPage}, before.length, {
            ...options,
            getSaved: async () => {
                const saved = await this.getSaved();
                isSaved = hashes.every(hash => hash in saved);
                return isSaved ? {total: 0, results: []} : null;
            }
        });
        if (isSaved) {
            return null; // another tab loaded them
        }

        if (page.results.length > 0) {
            await this.save(this.parse(page.results), page.results);
        }
        const results = [
            ...before,
            ...page.results.map(({strHash, strMinSellSubtotal, eCurrency, cSellOrders}) => ({strHash, strMinSellSubtotal, eCurrency, cSellOrders}))
        ];
        // Listings can sell between two pages, which moves the next ones up and past the page that's loaded.
        // With the highest total the skipped ones count as not found.
        const total = Math.max(pages?.total ?? 0, page.total);
        if (page.results.length > 0 && results.length < page.total) {
            return {appids, total, results};
        }

        if (new Set(results.map(({strHash}) => strHash)).size >= total) {
            const prices = this.parse(results);
            await this.save(Object.fromEntries(hashes.filter(hash => !(hash in prices)).map(hash => [hash, null])));
            // A search for normal cards has every one of these games that's for sale, not only the user's.
            // That says what a booster pack brings when it's opened, and what the missing cards cost.
            if (isFoil === false) {
                await CardValues.saveFromSearch(appids, results);
            }
        }
        return null;
    }

    /** As one of the user's items, they asked for it so it isn't held back */
    static async loadSack(options: QueueOptions): Promise<void> {
        const {lowestListing, currency} = await MarketBids.getSavedOrFetch(753, SackHash, undefined, {currency: CurrencyManager.storeCurrency, ...options});
        if (currency !== CurrencyManager.storeCurrency) {
            throw new Error(`The gem price isn't in ${CurrencyManager.storeCurrency}`);
        }
        // Another page can have loaded it a while ago
        await this.save({[SackHash]: lowestListing > 0 ? lowestListing / 100 : null}, [], await MarketBids.getExpiry(753, SackHash));
    }

    /**
     * Ends with the page, for a review that the user has open. Lists use a load that goes on on other pages.
     * @param onprogress Called before each request with the number of it, and of all of them as far as that's known
     */
    static async load(
        items: InventoryItem[],
        setSizes: Map<number, number>,
        signal: AbortSignal,
        onprogress: (request: number, total: number) => void
    ): Promise<void> {
        const searches = this.getSearches(items, setSizes);
        const requests = searches.map(search => this.estimate(search));
        const hasSack = items.some(item => item.hash === SackHash);
        let request = 0;
        const nextRequest = () => onprogress(++request, requests.reduce((sum, n) => sum + n, hasSack ? 1 : 0));

        for (const [index, search] of searches.entries()) {
            let pages: CardPages|null = null;
            do {
                if (signal.aborted) {
                    return;
                }
                nextRequest();
                pages = await this.loadPage(search, pages, {delay: BulkDelay, signal});
                if (pages) {
                    requests[index] = Math.ceil(pages.total / MaxResultsPerPage);
                }
            } while (pages);
        }

        // Last, so that a failure doesn't hold up the games
        if (hasSack && !signal.aborted) {
            nextRequest();
            await this.loadSack({delay: BulkDelay, signal});
        }
    }
}
