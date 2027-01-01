import {FreshAge, KeepAge} from "@Content/Modules/Market/age";
import LocalStorage from "@Core/Storage/LocalStorage";

const NotCard = / \((?:Foil|Foil Trading Card)\)$| Booster Pack$/;

export interface CardPrice {
    price: number|null, // of the lowest listing in hundredths, null when none was for sale
    loadedAt: number
}

/**
 * Lowest listings of single cards, from anything that had them: an order book, a search, or a page of Steam's own.
 * They bring what a badge costs up to date between two loads of CardValues, which has every card of a game. This sends nothing.
 */
export default class CardPrices {

    /** By market hash, whatever their age */
    static async getKept(currency: string): Promise<Map<string, CardPrice>> {
        const oldest = Date.now() - KeepAge;
        return new Map(Object.entries(await LocalStorage.get("card_prices") ?? {})
            .filter(([, saved]) => saved.currency === currency && saved.loadedAt > oldest)
            .map(([hash, {price, loadedAt}]) => [hash, {price, loadedAt}]));
    }

    /**
     * Foil cards and packs are left out. Other items can't be told from a card by their name, they do no harm here.
     * @param options.isCached Steam can have given an older answer, so it doesn't replace one from the last hour
     */
    static async save(prices: Record<string, number|null>, currency: string, loadedAt: number, {isCached = false} = {}): Promise<void> {
        const cards = Object.entries(prices).filter(([hash]) => /^\d+-/.test(hash) && !NotCard.test(hash));
        if (cards.length === 0) {
            return;
        }
        await navigator.locks.request("as_card_prices", async () => {
            const oldest = Date.now() - KeepAge;
            const saved = Object.fromEntries(
                Object.entries(await LocalStorage.get("card_prices") ?? {}).filter(([, {loadedAt}]) => loadedAt > oldest)
            );
            let hasChanged = false;
            for (const [hash, price] of cards) {
                const known = saved[hash];
                if (!known || known.currency !== currency || known.loadedAt < loadedAt - (isCached ? FreshAge : 0)) {
                    saved[hash] = {price, currency, loadedAt};
                    hasChanged = true;
                }
            }
            if (hasChanged) {
                await LocalStorage.set("card_prices", saved);
            }
        });
    }
}
