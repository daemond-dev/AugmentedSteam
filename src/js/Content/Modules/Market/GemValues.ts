import {type InventoryItem, ItemType} from "@Background/Modules/Inventory/_types";
import LocalStorage from "@Core/Storage/LocalStorage";

export interface KnownGems {
    values: Record<string, number>, // by market hash
    /** Not asked for this item itself. Steam refuses a wrong one, so the worst it costs is a request for the real value. */
    inferred: ReadonlySet<string>
}

/** All cards of a game with the same border give the same gems, null for other items */
export function getCardKey({type, gemAppid, isFoil}: InventoryItem): string|null {
    return type === ItemType.TradingCard && gemAppid ? `${gemAppid}/${isFoil ? 1 : 0}` : null;
}

/**
 * What an item turns into, from everything that's saved. Sends nothing.
 * @param saved Asked for the user's own items
 * @param listGems From the list of items to buy for gems, 0 there means it can't be turned into gems
 * @param cardGems By game and border
 */
export function resolveGemValues(
    items: InventoryItem[],
    saved: Record<string, number>,
    listGems: Record<string, number>,
    cardGems: Record<string, number>
): KnownGems {
    // Values saved before they were kept by game count too
    const byCard: Map<string, number> = new Map(Object.entries(cardGems));
    for (const item of items) {
        const key = getCardKey(item);
        const value = saved[item.hash];
        if (key && value !== undefined && !byCard.has(key)) {
            byCard.set(key, value);
        }
    }

    const values: Record<string, number> = {};
    const inferred: Set<string> = new Set();
    for (const item of items) {
        const {hash} = item;
        const exact = saved[hash];
        if (exact !== undefined) {
            values[hash] = exact;
            continue;
        }

        const key = getCardKey(item);
        const other = (key ? byCard.get(key) : undefined) ?? (listGems[hash] || undefined);
        if (other !== undefined && item.gemAppid) {
            values[hash] = other;
            inferred.add(hash);
        }
    }
    return {values, inferred};
}

/** Items that need a request of their own: one card for each game and border, and every other item */
export function getGemRequests(items: InventoryItem[]): InventoryItem[] {
    const keys: Set<string> = new Set();
    return items.filter(item => {
        const key = getCardKey(item);
        if (key === null) {
            return true;
        }
        if (keys.has(key)) {
            return false;
        }
        keys.add(key);
        return true;
    });
}

export interface SavedGems {
    saved: Record<string, number>,
    listGems: Record<string, number>,
    cardGems: Record<string, number>
}

export default class GemValues {

    /** The three places gem values are saved in, see resolveGemValues */
    static async getSaved(): Promise<SavedGems> {
        const [saved, listGems, cardGems] = await Promise.all([
            LocalStorage.get("gem_values"),
            LocalStorage.get("item_gems"),
            LocalStorage.get("card_gems")
        ]);
        return {saved: saved ?? {}, listGems: listGems ?? {}, cardGems: cardGems ?? {}};
    }
}
