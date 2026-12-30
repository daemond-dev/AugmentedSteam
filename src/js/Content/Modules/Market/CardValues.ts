import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
import Price from "@Content/Modules/Currency/Price";
import MarketSearch, {MaxResultsPerPage, type TMarketSearchAsset} from "@Content/Modules/Market/MarketSearch";
import {getReceived} from "@Content/Modules/Market/profit";
import {ItemType} from "@Background/Modules/Inventory/_types";
import LocalStorage from "@Core/Storage/LocalStorage";

const LockName = "as_card_values";
const MaxAge = 60 * 60 * 1000;
const MaxGames = 40; // per request, keeps the address short

/** What the normal cards of a game sell for at their lowest listings, in hundredths */
export interface CardValue {
    average: number, // after fees
    low: number,
    high: number,
    listed: number // different cards that are for sale, none means nothing can be said
}

export interface CardGame {
    appid: number,
    setSize: number
}

/** The average card of a game, saved for an hour. As many games share a request as their cards fit in one. */
export default class CardValues {

    static async getSaved(): Promise<Map<number, CardValue>> {
        const now = Date.now();
        const currency = CurrencyManager.storeCurrency;
        const result: Map<number, CardValue> = new Map();
        for (const [appid, {expiry, currency: savedCurrency, ...value}] of Object.entries(await LocalStorage.get("card_values") ?? {})) {
            if (expiry > now && savedCurrency === currency) {
                result.set(Number(appid), value);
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
    static async load(games: CardGame[], options: {delay?: number, signal?: AbortSignal}): Promise<void> {
        const appids = games.map(({appid}) => appid);
        const search = {appids, types: [ItemType.TradingCard], isFoil: false, count: MaxResultsPerPage};
        const results: TMarketSearchAsset[] = [];
        let total = 0;
        do {
            const page = await MarketSearch.loadPage(search, results.length, options);
            if (page.results.length === 0) {
                break;
            }
            results.push(...page.results);
            total = page.total;
        } while (results.length < total);
        await this.saveFromSearch(appids, results);
    }

    /** @param assets Everything that's for sale of these games, foil cards and packs are left out */
    static async saveFromSearch(appids: number[], assets: TMarketSearchAsset[]): Promise<void> {
        const currency = CurrencyManager.storeCurrency;
        const prices: Map<number, Map<string, number>> = new Map(appids.map(appid => [appid, new Map()]));
        for (const {strHash, strMinSellSubtotal, eCurrency} of assets) {
            if (/ \((?:Foil|Foil Trading Card)\)$| Booster Pack$/.test(strHash)) {
                continue;
            }
            if (CurrencyManager.currencyIdToCode(eCurrency) !== currency) {
                throw new Error(`Prices aren't in ${currency}`);
            }
            const price = Math.round((Price.parseFromString(strMinSellSubtotal, currency)?.value ?? 0) * 100);
            if (price > 0) {
                prices.get(parseInt(strHash))?.set(strHash, price);
            }
        }

        const now = Date.now();
        await navigator.locks.request(LockName, async () => {
            const saved = Object.fromEntries(
                Object.entries(await LocalStorage.get("card_values") ?? {}).filter(([, {expiry}]) => expiry > now)
            );
            for (const [appid, cards] of prices) {
                const amounts = [...cards.values()];
                const listed = amounts.length;
                saved[appid] = {
                    average: listed ? amounts.reduce((sum, amount) => sum + getReceived(amount), 0) / listed : 0,
                    low: listed ? Math.min(...amounts) : 0,
                    high: listed ? Math.max(...amounts) : 0,
                    listed,
                    currency,
                    expiry: now + MaxAge
                };
            }
            await LocalStorage.set("card_values", saved);
        });
    }
}
