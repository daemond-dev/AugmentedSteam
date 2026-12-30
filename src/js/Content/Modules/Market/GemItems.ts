import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
import Price from "@Content/Modules/Currency/Price";
import RequestData from "@Content/Modules/Data/RequestData";
import GemTypeValues, {type TGemType} from "@Content/Modules/Market/GemTypeValues";
import MarketSearch, {MaxResultsPerPage} from "@Content/Modules/Market/MarketSearch";
import SteamQueue from "@Content/Modules/Market/SteamQueue";
import {ItemType} from "@Background/Modules/Inventory/_types";
import LocalStorage from "@Core/Storage/LocalStorage";

const LockName = "as_gem_items";
const LoadLockName = "as_load_gem_items";
const MaxAge = 60 * 60 * 1000;
const CommunityAppid = 753;
export const GamesPerSearch = 60;
export const TypesPerPage = 30;

/** The cheapest background or emoticon of a game */
export interface GemItem {
    hash: string|null, // null when none are cheap enough
    price: number, // in hundredths
    forSale: number|null
}

interface Options {
    delay?: number,
    signal?: AbortSignal
}

/**
 * Backgrounds and emoticons that can be bought to turn them into gems.
 * All of a game's have given the same number of gems so far, so a game that gives too few isn't looked at again.
 */
export default class GemItems {

    static async getSaved(): Promise<Map<number, GemItem>> {
        const now = Date.now();
        const currency = CurrencyManager.storeCurrency;
        const result: Map<number, GemItem> = new Map();
        for (const [appid, {hash, price, forSale, ...saved}] of Object.entries(await LocalStorage.get("gem_items") ?? {})) {
            if (saved.expiry > now && saved.currency === currency) {
                result.set(Number(appid), {hash, price, forSale});
            }
        }
        return result;
    }

    /** By market hash, 0 for items that can't be turned into gems */
    static async getGems(): Promise<Record<string, number>> {
        return await LocalStorage.get("item_gems") ?? {};
    }

    private static async save(items: Map<number, GemItem>): Promise<void> {
        const now = Date.now();
        const currency = CurrencyManager.storeCurrency;
        await navigator.locks.request(LockName, async () => {
            const saved = Object.fromEntries(
                Object.entries(await LocalStorage.get("gem_items") ?? {}).filter(([, {expiry}]) => expiry > now)
            );
            for (const [appid, item] of items) {
                saved[appid] = {...item, currency, expiry: now + MaxAge};
            }
            await LocalStorage.set("gem_items", saved);
        });
    }

    private static async saveGems(hash: string, gems: number): Promise<void> {
        await navigator.locks.request(LockName, async () => {
            await LocalStorage.set("item_gems", {...await LocalStorage.get("item_gems"), [hash]: gems});
        });
    }

    /**
     * Finds the cheapest one of each game, saved after every request.
     * The search starts with the lowest price, so games that were found are left out of the next request.
     * @param onrequest Called before each request with the number of games that are left
     */
    static async loadCheapest(appids: number[], maxPrice: number, options: Options, onrequest: (left: number) => void): Promise<void> {
        // Held until they're saved, so another tab doesn't load the same ones
        await navigator.locks.request(LoadLockName, {signal: options.signal}, async () => {
            const saved = await this.getSaved();
            await this.requestCheapest(appids.filter(appid => !saved.has(appid)), maxPrice, options, onrequest);
        });
    }

    private static async requestCheapest(appids: number[], maxPrice: number, options: Options, onrequest: (left: number) => void): Promise<void> {
        const currency = CurrencyManager.storeCurrency;
        let left = appids;
        let start = 0;
        while (left.length > 0) {
            options.signal?.throwIfAborted();
            onrequest(left.length);
            const {total, results} = await MarketSearch.loadPage({
                appids: left,
                types: [ItemType.ProfileBackground, ItemType.Emoticon],
                maxPrice,
                cheapestFirst: true,
                count: MaxResultsPerPage
            }, start, options);

            const found: Map<number, GemItem> = new Map();
            for (const {strHash, strMinSellSubtotal, eCurrency, cSellOrders} of results) {
                if (CurrencyManager.currencyIdToCode(eCurrency) !== currency) {
                    throw new Error(`Prices aren't in ${currency}`);
                }
                const appid = parseInt(strHash);
                const price = Math.round((Price.parseFromString(strMinSellSubtotal, currency)?.value ?? 0) * 100);
                if (price > 0 && left.includes(appid) && price < (found.get(appid)?.price ?? Infinity)) {
                    found.set(appid, {hash: strHash, price, forSale: cSellOrders ?? null});
                }
            }

            const isLast = results.length === 0 || start + results.length >= total;
            left = left.filter(appid => !found.has(appid));
            if (isLast) {
                left.forEach(appid => found.set(appid, {hash: null, price: 0, forSale: null}));
                left = [];
            }
            await this.save(found);
            start = found.size > 0 ? 0 : start + results.length;
        }
    }

    /**
     * The order page for several items has the details of all of them, that's one request for up to 30.
     * Guessing the item type gives wrong values, so it only comes from the item's own link.
     */
    static loadTypes(hashes: string[], options: Options): Promise<Map<string, TGemType|null>> {
        return SteamQueue.run(async () => {
            const url = new URL("https://steamcommunity.com/market/multibuy");
            url.searchParams.set("appid", String(CommunityAppid));
            for (const hash of hashes) {
                url.searchParams.append("items[]", hash);
                url.searchParams.append("qty[]", "1");
            }

            const json = (await RequestData.getText(url)).match(/var g_rgAssets = (\{.*\});/)?.[1];
            if (!json) {
                throw new Error("The order page has no items");
            }
            const assets = JSON.parse(json) as Record<string, Record<string, Record<string, {
                market_hash_name: string,
                owner_actions?: Array<{link: string}>
            }>>>;

            const types: Map<string, TGemType|null> = new Map();
            for (const items of Object.values(assets[CommunityAppid] ?? {})) {
                for (const {market_hash_name: hash, owner_actions: actions} of Object.values(items)) {
                    const m = actions?.map(({link}) => link.match(/^javascript:GetGooValue\([^,]+,[^,]+,\s*(\d+),\s*(\d+),\s*(\d+)\s*\)/)).find(Boolean);
                    types.set(hash, m ? {appid: Number(m[1]), itemType: Number(m[2]), border: Number(m[3])} : null);
                }
            }
            if (types.size === 0) {
                throw new Error("The order page has no items");
            }
            return types;
        }, options);
    }

    /** @returns false when Steam didn't say */
    static async loadGems(hash: string, type: TGemType|null, options: Options): Promise<boolean> {
        const gems = type ? await GemTypeValues.get(type, options) : 0;
        if (gems === null) {
            return false;
        }
        await this.saveGems(hash, gems);
        return true;
    }
}
