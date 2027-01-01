import {KeepAge} from "@Content/Modules/Market/age";
import {getStaleAges} from "@Content/Modules/Market/marketSpeed";
import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
import Price from "@Content/Modules/Currency/Price";
import CardNames from "@Content/Modules/Market/CardNames";
import MarketSearch, {MaxResultsPerPage, type TMarketSearchAsset} from "@Content/Modules/Market/MarketSearch";
import {ItemType} from "@Background/Modules/Inventory/_types";
import type {QueueOptions} from "@Content/Modules/Market/SteamQueue";
import LocalStorage from "@Core/Storage/LocalStorage";

const LockName = "as_card_values";
const LoadLockName = "as_load_card_values";
const MaxAge = 60 * 60 * 1000;
const MaxGames = 40; // per request, keeps the address short

/** A normal card with its lowest listing */
export interface PricedCard {
    hash: string,
    price: number, // in hundredths
    forSale?: number // copies at any price, not saved by older versions
}

export interface KeptCards {
    cards: PricedCard[],
    loadedAt: number,
    staleAt: number // when the card that sells most often should be loaded again
}

export interface CardGame {
    appid: number,
    setSize: number
}

/** Only what's read from a search result */
export type FoundCard = Pick<TMarketSearchAsset, "strHash"|"strMinSellSubtotal"|"eCurrency"|"cSellOrders">;

/** The first pages of a search that has more than one */
export interface CardPages {
    appids: number[],
    total: number,
    results: FoundCard[]
}

/**
 * The cards of a game that are for sale. As many games share a request as their cards fit in one.
 * They count as current for an hour and stay saved until newer ones come, only getKept returns the older ones.
 */
export default class CardValues {

    static async getSaved(): Promise<Map<number, PricedCard[]>> {
        const now = Date.now();
        const currency = CurrencyManager.storeCurrency;
        const result: Map<number, PricedCard[]> = new Map();
        for (const [appid, saved] of Object.entries(await LocalStorage.get("card_values") ?? {})) {
            if (saved.expiry > now && saved.currency === currency && saved.cards) {
                result.set(Number(appid), saved.cards);
            }
        }
        return result;
    }

    /** Also the ones that are too old to count as current, each with the time it was loaded. Only for lists that show the age. */
    static async getKept(): Promise<Map<number, KeptCards>> {
        const oldest = Date.now() - KeepAge;
        const getStaleAge = await getStaleAges(753);
        const currency = CurrencyManager.storeCurrency;
        const result: Map<number, KeptCards> = new Map();
        for (const [appid, saved] of Object.entries(await LocalStorage.get("card_values") ?? {})) {
            const loadedAt = saved.expiry - MaxAge;
            if (loadedAt > oldest && saved.currency === currency && saved.cards) {
                result.set(Number(appid), {
                    cards: saved.cards,
                    loadedAt,
                    staleAt: loadedAt + Math.min(...(saved.cards.length > 0 ? saved.cards : [{hash: ""}]).map(({hash}) => getStaleAge(hash)))
                });
            }
        }
        return result;
    }

    static getBatches(games: CardGame[]): CardGame[][] {
        const batches: CardGame[][] = [];
        let cards = Infinity;
        for (const game of games) {
            const last = batches[batches.length - 1];
            if (!last || last.length === MaxGames || cards + game.setSize > MaxResultsPerPage) {
                batches.push([game]);
                cards = game.setSize;
            } else {
                last.push(game);
                cards += game.setSize;
            }
        }
        return batches;
    }

    /** One request for a batch, another one only if there are more cards than expected */
    static async load(games: CardGame[], options: QueueOptions): Promise<void> {
        // Held until they're saved, so another tab doesn't load the same ones
        await navigator.locks.request(LoadLockName, {signal: options.signal}, async () => {
            let pages: CardPages|null = null;
            do {
                pages = await this.loadPage(games, pages, options);
            } while (pages);
        });
    }

    /**
     * One request at most
     * @param pages What the call before it returned
     * @returns what's found so far when there's more, null once everything is saved
     */
    static async loadPage(games: CardGame[], pages: CardPages|null, options: QueueOptions): Promise<CardPages|null> {
        const saved = await this.getSaved();
        const missing = (pages?.appids ?? games.map(({appid}) => appid)).filter(appid => !saved.has(appid));
        if (missing.length === 0) {
            return null;
        }
        const appids = pages?.appids ?? missing;
        const search = {appids, types: [ItemType.TradingCard], isFoil: false, count: MaxResultsPerPage};
        const {total, results: found} = await MarketSearch.loadPage(search, pages?.results.length ?? 0, options);
        const results = [
            ...pages?.results ?? [],
            ...found.map(({strHash, strMinSellSubtotal, eCurrency, cSellOrders}) => ({strHash, strMinSellSubtotal, eCurrency, cSellOrders}))
        ];
        if (found.length > 0 && results.length < total) {
            return {appids, total, results};
        }
        await this.saveFromSearch(appids, results);
        return null;
    }

    /** @param assets Everything that's for sale of these games, foil cards and packs are left out */
    static async saveFromSearch(appids: number[], assets: FoundCard[]): Promise<void> {
        const currency = CurrencyManager.storeCurrency;
        const cards = assets.filter(({strHash}) => !/ \((?:Foil|Foil Trading Card)\)$| Booster Pack$/.test(strHash));
        await CardNames.add(new Map(appids.map(appid => [
            appid,
            cards.map(({strHash}) => strHash).filter(hash => parseInt(hash) === appid)
        ])));

        const prices: Map<number, Map<string, PricedCard>> = new Map(appids.map(appid => [appid, new Map()]));
        for (const {strHash, strMinSellSubtotal, eCurrency, cSellOrders} of cards) {
            if (CurrencyManager.currencyIdToCode(eCurrency) !== currency) {
                throw new Error(`Prices aren't in ${currency}`);
            }
            const price = Math.round((Price.parseFromString(strMinSellSubtotal, currency)?.value ?? 0) * 100);
            if (price > 0) {
                prices.get(parseInt(strHash))?.set(strHash, {hash: strHash, price, ...Number.isFinite(cSellOrders) ? {forSale: cSellOrders} : {}});
            }
        }

        const now = Date.now();
        await navigator.locks.request(LockName, async () => {
            const saved = Object.fromEntries(
                Object.entries(await LocalStorage.get("card_values") ?? {}).filter(([, {expiry}]) => expiry - MaxAge > now - KeepAge)
            );
            for (const [appid, cards] of prices) {
                saved[appid] = {
                    cards: Array.from(cards.values()),
                    currency,
                    expiry: now + MaxAge
                };
            }
            await LocalStorage.set("card_values", saved);
        });
    }
}
