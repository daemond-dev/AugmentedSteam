import {KeepAge} from "@Content/Modules/Market/age";
import {HTTPError} from "@Core/Errors/Errors";
import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
import Price from "@Content/Modules/Currency/Price";
import RequestData from "@Content/Modules/Data/RequestData";
import GemTypeValues, {RetryDelay, type TGemType} from "@Content/Modules/Market/GemTypeValues";
import MarketSearch, {MaxResultsPerPage} from "@Content/Modules/Market/MarketSearch";
import SteamQueue from "@Content/Modules/Market/SteamQueue";
import {ItemType} from "@Background/Modules/Inventory/_types";
import {getStaleAges} from "@Content/Modules/Market/marketSpeed";
import LocalStorage from "@Core/Storage/LocalStorage";

const LockName = "as_gem_items";
const LoadLockName = "as_load_gem_items";
const LoadGemsLockName = "as_load_item_gems";
const MaxAge = 60 * 60 * 1000;
const CommunityAppid = 753;
export const GamesPerSearch = 60;
export const TypesPerPage = 30;

/** What's looked for: backgrounds and emoticons, or foil cards */
export type GemItemKind = "items"|"foils";

/** The cheapest background or emoticon of a game, or its cheapest foil card */
export interface GemItem {
    hash: string|null, // null when none are cheap enough
    price: number, // in hundredths
    forSale: number|null
}

interface Options {
    delay?: number,
    signal?: AbortSignal
}

const MaxFailures = 3;

interface GemsProgress {
    failed: string[], // the last requests in a row that failed
    onrequest: () => void, // before each request
    onsaved: () => Promise<void> // also at the start, another tab could have saved some
}

/**
 * Backgrounds, emoticons and foil cards that can be bought to turn them into gems.
 * All of a game's of one kind have given the same number of gems so far, so a game that gives too few isn't looked at again.
 */
export default class GemItems {

    private static getKey(kind: GemItemKind): "gem_items"|"gem_foils" {
        return kind === "foils" ? "gem_foils" : "gem_items";
    }

    static async getSaved(kind: GemItemKind = "items"): Promise<Map<number, GemItem>> {
        const now = Date.now();
        const currency = CurrencyManager.storeCurrency;
        const result: Map<number, GemItem> = new Map();
        for (const [appid, {hash, price, forSale, ...saved}] of Object.entries(await LocalStorage.get(this.getKey(kind)) ?? {})) {
            if (saved.expiry > now && saved.currency === currency) {
                result.set(Number(appid), {hash, price, forSale});
            }
        }
        return result;
    }

    /**
     * By market hash, 0 for items that can't be turned into gems.
     * With the values that were asked for the user's own items, those aren't asked for again.
     */
    static async getGems(): Promise<Record<string, number>> {
        return {...await LocalStorage.get("gem_values"), ...await LocalStorage.get("item_gems")};
    }

    /** Only of what was found here, so cards of the user don't count for the items of their game */
    static async getFoundGems(): Promise<Record<string, number>> {
        return await LocalStorage.get("item_gems") ?? {};
    }

    /** Market hashes of items Steam gave no gem value for a short while ago */
    static async getUnknown(): Promise<Set<string>> {
        const now = Date.now();
        return new Set(Object.entries(await LocalStorage.get("unknown_item_gems") ?? {})
            .filter(([, expiry]) => expiry > now)
            .map(([hash]) => hash));
    }

    /** Also the ones that are too old to count as current, each with the time it was loaded. Only for lists that show the age. */
    static async getKept(kind: GemItemKind = "items"): Promise<Map<number, GemItem & {loadedAt: number, staleAt: number}>> {
        const oldest = Date.now() - KeepAge;
        const currency = CurrencyManager.storeCurrency;
        const getStaleAge = await getStaleAges(CommunityAppid);
        return new Map(Object.entries(await LocalStorage.get(this.getKey(kind)) ?? {})
            .filter(([, saved]) => saved.currency === currency && saved.expiry - MaxAge > oldest)
            .map(([appid, {hash, price, forSale, expiry}]) => {
                const loadedAt = expiry - MaxAge;
                return [Number(appid), {hash, price, forSale, loadedAt, staleAt: loadedAt + getStaleAge(hash ?? "")}];
            }));
    }

    private static async save(kind: GemItemKind, items: Map<number, GemItem>): Promise<void> {
        const now = Date.now();
        const currency = CurrencyManager.storeCurrency;
        await navigator.locks.request(LockName, async () => {
            const saved = Object.fromEntries(
                Object.entries(await LocalStorage.get(this.getKey(kind)) ?? {}).filter(([, {expiry}]) => expiry - MaxAge > now - KeepAge)
            );
            for (const [appid, item] of items) {
                saved[appid] = {...item, currency, expiry: now + MaxAge};
            }
            await LocalStorage.set(this.getKey(kind), saved);
        });
    }

    /** Known until the gems of the item are, so the order page isn't loaded again after a stop */
    static async getTypes(): Promise<Record<string, TGemType>> {
        return await LocalStorage.get("item_gem_types") ?? {};
    }

    private static async saveTypes(types: Record<string, TGemType>): Promise<void> {
        await navigator.locks.request(LockName, async () => {
            await LocalStorage.set("item_gem_types", {...await LocalStorage.get("item_gem_types"), ...types});
        });
    }

    private static async saveGems(gems: Record<string, number>): Promise<void> {
        await navigator.locks.request(LockName, async () => {
            await LocalStorage.set("item_gems", {...await LocalStorage.get("item_gems"), ...gems});
            const types = Object.entries(await LocalStorage.get("item_gem_types") ?? {}).filter(([hash]) => !(hash in gems));
            await LocalStorage.set("item_gem_types", Object.fromEntries(types));
        });
    }

    private static async saveUnknown(hashes: string[]): Promise<void> {
        const now = Date.now();
        await navigator.locks.request(LockName, async () => {
            const saved = Object.entries(await LocalStorage.get("unknown_item_gems") ?? {}).filter(([, expiry]) => expiry > now);
            await LocalStorage.set("unknown_item_gems", {
                ...Object.fromEntries(saved),
                ...Object.fromEntries(hashes.map(hash => [hash, now + RetryDelay]))
            });
        });
    }

    /**
     * Finds the cheapest one of each game, saved after every request.
     * The search starts with the lowest price, so games that were found are left out of the next request.
     * @param maxPrices The most an item of each game can cost
     * @param onrequest Called before each request with the number of games that are left
     */
    static async loadCheapest(
        kind: GemItemKind,
        maxPrices: ReadonlyMap<number, number>,
        options: Options,
        onrequest: (left: number) => void
    ): Promise<void> {
        // Held until they're saved, so another tab doesn't load the same ones
        await navigator.locks.request(LoadLockName, {signal: options.signal}, async () => {
            const saved = await this.getSaved(kind);
            await this.requestCheapest(kind, new Map(Array.from(maxPrices).filter(([appid]) => !saved.has(appid))), options, onrequest);
        });
    }

    private static async requestCheapest(
        kind: GemItemKind,
        maxPrices: ReadonlyMap<number, number>,
        options: Options,
        onrequest: (left: number) => void
    ): Promise<void> {
        const currency = CurrencyManager.storeCurrency;
        const maxPrice = Math.max(...maxPrices.values()); // a search has one for all of its games
        let left = Array.from(maxPrices.keys());
        let start = 0;
        while (left.length > 0) {
            options.signal?.throwIfAborted();
            onrequest(left.length);
            const {total, results} = await MarketSearch.loadPage({
                appids: left,
                ...kind === "foils"
                    ? {types: [ItemType.TradingCard], isFoil: true}
                    : {types: [ItemType.ProfileBackground, ItemType.Emoticon]},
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

            for (const [appid, {price}] of found) {
                if (price > maxPrices.get(appid)!) {
                    found.set(appid, {hash: null, price: 0, forSale: null}); // its cheapest one, so the others cost too much as well
                }
            }

            const isLast = results.length === 0 || start + results.length >= total;
            left = left.filter(appid => !found.has(appid));
            if (isLast) {
                left.forEach(appid => found.set(appid, {hash: null, price: 0, forSale: null}));
                left = [];
            }
            await this.save(kind, found);
            start = found.size > 0 ? 0 : start + results.length;
        }
    }

    /**
     * The order page for several items has the details of all of them, that's one request for up to 30.
     * Guessing the item type gives wrong values, so it only comes from the item's own link.
     */
    private static loadTypes(hashes: string[], options: Options): Promise<Map<string, TGemType|null>> {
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

    /**
     * Every item has a type of its own, so that's one request for each on top of the one for their types.
     * @param hashes Up to TypesPerPage of them
     */
    static async loadGems(hashes: string[], options: Options, progress: GemsProgress): Promise<void> {
        const {onrequest, onsaved} = progress;
        // Held until they're all saved, so another tab doesn't load the same ones
        await navigator.locks.request(LoadGemsLockName, {signal: options.signal}, async () => {
            await onsaved();
            const [gems, types, unknown] = await Promise.all([this.getGems(), this.getTypes(), this.getUnknown()]);
            const missing = hashes.filter(hash => gems[hash] === undefined && !unknown.has(hash));
            const untyped = missing.filter(hash => !types[hash]);
            if (untyped.length > 0) {
                onrequest();
                const loaded = await this.loadTypes(untyped, options);
                const typed = [...loaded].filter((entry): entry is [string, TGemType] => entry[1] !== null);
                Object.assign(types, Object.fromEntries(typed));
                await this.saveTypes(Object.fromEntries(typed));
                // These can't be turned into gems, and the page left the others out
                await this.saveGems(Object.fromEntries(untyped.filter(hash => loaded.get(hash) === null).map(hash => [hash, 0])));
                await this.saveUnknown(untyped.filter(hash => !loaded.has(hash)));
                await onsaved();
            }

            for (const hash of missing.filter(hash => types[hash])) {
                options.signal?.throwIfAborted();
                onrequest();
                let value: number|null;
                try {
                    value = await GemTypeValues.get(types[hash]!, {...options, throwFailed: true});
                } catch (e) {
                    // Only what a single item can cause. Several in a row mean that something else is wrong.
                    if (!(e instanceof HTTPError || e instanceof SyntaxError) || progress.failed.length + 1 === MaxFailures) {
                        throw e;
                    }
                    console.error(e);
                    progress.failed.push(hash);
                    continue;
                }
                await this.saveUnknown(progress.failed.splice(0));
                await (value === null ? this.saveUnknown([hash]) : this.saveGems({[hash]: value}));
                await onsaved();
            }
        });
    }
}
