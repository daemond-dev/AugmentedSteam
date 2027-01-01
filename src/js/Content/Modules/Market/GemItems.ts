import {KeepAge} from "@Content/Modules/Market/age";
import {HTTPError} from "@Core/Errors/Errors";
import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
import Price from "@Content/Modules/Currency/Price";
import RequestData from "@Content/Modules/Data/RequestData";
import GemTypeValues, {RetryDelay, type TGemType} from "@Content/Modules/Market/GemTypeValues";
import MarketSearch, {MaxResultsPerPage} from "@Content/Modules/Market/MarketSearch";
import SteamQueue, {type QueueOptions} from "@Content/Modules/Market/SteamQueue";
import {ItemType} from "@Background/Modules/Inventory/_types";
import {getStaleAges} from "@Content/Modules/Market/marketSpeed";
import LocalStorage from "@Core/Storage/LocalStorage";

const LockName = "as_gem_items";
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

    static async saveUnknown(hashes: string[]): Promise<void> {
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
     * Finds the cheapest one of each game, with one request at most.
     * The search starts with the lowest price, so games that were found are left out of the next request.
     * @param maxPrices The most an item of each game can cost
     * @param start What the call before it returned
     * @returns where the next search starts, null when none of the games are left
     */
    static async loadCheapest(
        kind: GemItemKind,
        maxPrices: ReadonlyMap<number, number>,
        start: number,
        options: QueueOptions
    ): Promise<number|null> {
        const currency = CurrencyManager.storeCurrency;
        const saved = await this.getSaved(kind);
        const left = Array.from(maxPrices.keys()).filter(appid => !saved.has(appid));
        if (left.length === 0) {
            return null;
        }
        const {total, results} = await MarketSearch.loadPage({
            appids: left,
            ...kind === "foils"
                ? {types: [ItemType.TradingCard], isFoil: true}
                : {types: [ItemType.ProfileBackground, ItemType.Emoticon]},
            maxPrice: Math.max(...maxPrices.values()), // a search has one for all of its games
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

        const none: GemItem = {hash: null, price: 0, forSale: null};
        for (const [appid, {price}] of found) {
            if (price > maxPrices.get(appid)!) {
                found.set(appid, none); // its cheapest one, so the others cost too much as well
            }
        }
        const isLast = results.length === 0 || start + results.length >= total;
        if (isLast) {
            left.filter(appid => !found.has(appid)).forEach(appid => found.set(appid, none));
        }
        await this.save(kind, found);
        if (isLast || left.every(appid => found.has(appid))) {
            return null;
        }
        return found.size > 0 ? 0 : start + results.length;
    }

    /**
     * The order page for several items has the details of all of them, that's one request for up to 30.
     * Guessing the item type gives wrong values, so it only comes from the item's own link.
     */
    private static loadTypes(hashes: string[], options: QueueOptions): Promise<Map<string, TGemType|null>> {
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
     * What it takes to ask for their gems, in one request at most. Every item has a type of its own.
     * @param hashes Up to TypesPerPage of them
     */
    static async loadItemTypes(hashes: string[], options: QueueOptions): Promise<void> {
        const [gems, types, unknown] = await Promise.all([this.getGems(), this.getTypes(), this.getUnknown()]);
        const untyped = hashes.filter(hash => gems[hash] === undefined && !unknown.has(hash) && !types[hash]);
        if (untyped.length === 0) {
            return;
        }
        const loaded = await this.loadTypes(untyped, options);
        await this.saveTypes(Object.fromEntries([...loaded].filter((entry): entry is [string, TGemType] => entry[1] !== null)));
        // These can't be turned into gems, and the page left the others out
        await this.saveGems(Object.fromEntries(untyped.filter(hash => loaded.get(hash) === null).map(hash => [hash, 0])));
        await this.saveUnknown(untyped.filter(hash => !loaded.has(hash)));
    }

    /**
     * One request at most, and none when its type isn't known
     * @throws what canSkip says something about
     */
    static async loadGems(hash: string, options: QueueOptions): Promise<void> {
        const [gems, types, unknown] = await Promise.all([this.getGems(), this.getTypes(), this.getUnknown()]);
        const type = types[hash];
        if (gems[hash] !== undefined || unknown.has(hash) || !type) {
            return;
        }
        const value = await GemTypeValues.get(type, {...options, throwFailed: true});
        await (value === null ? this.saveUnknown([hash]) : this.saveGems({[hash]: value}));
    }

    /** Whether it can be about a single item. Several in a row mean that something else is wrong. */
    static canSkip(e: unknown): boolean {
        return e instanceof HTTPError || e instanceof SyntaxError;
    }
}
