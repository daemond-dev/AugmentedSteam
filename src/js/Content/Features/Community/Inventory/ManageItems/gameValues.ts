import type {InventoryItem} from "@Background/Modules/Inventory/_types";
import {countCopies} from "@Content/Features/Community/Inventory/ManageItems/itemList";
import {isStale} from "@Content/Modules/Market/age";
import getOldest from "@Content/Features/Community/Inventory/ManageItems/oldest";
import type {ItemPriceMap, KeptPrice} from "@Content/Modules/Market/ItemPrices";

export interface GameValue {
    appid: number,
    game: string,
    items: InventoryItem[], // only the ones that can be sold
    copies: number,
    value: number,
    unloaded: InventoryItem[], // no current price
    unknown: number, // different items without any price, also no old one
    loadedAt: number|null, // the oldest price in the value, null when they're all current
    unlisted: number // copies of items that nobody is selling
}

/**
 * The current price, or else the last one with the time it was loaded. Only for what shows the age, never to sell at.
 * Undefined when there's neither.
 */
export function getLastPrice(
    hash: string, prices: ItemPriceMap, kept: Record<string, KeptPrice>
): {value: number|null, loadedAt: number|null}|undefined {
    const price = prices[hash];
    return price === undefined ? kept[hash] : {value: price, loadedAt: null};
}

/**
 * Most copies first, those games give the most prices for a request
 * @param kept Also older prices, for a list that shows their age
 */
export default function getGameValues(items: InventoryItem[], prices: ItemPriceMap, kept: Record<string, KeptPrice> = {}): GameValue[] {
    const games: Map<number, GameValue> = new Map();
    for (const item of items) {
        const copies = countCopies(item, {marketableOnly: true});
        if (copies === 0) {
            continue;
        }

        let game = games.get(item.appid);
        if (!game) {
            game = {appid: item.appid, game: item.game, items: [], copies: 0, value: 0, unloaded: [], unknown: 0, loadedAt: null, unlisted: 0};
            games.set(item.appid, game);
        }
        game.items.push(item);
        game.copies += copies;

        if (prices[item.hash] === undefined) {
            game.unloaded.push(item);
        }
        const price = getLastPrice(item.hash, prices, kept);
        if (!price) {
            game.unknown++;
            continue;
        }
        game.loadedAt = getOldest([game.loadedAt, price.loadedAt]);
        if (price.value === null) {
            game.unlisted += copies;
        } else {
            game.value += price.value * copies;
        }
    }
    return Array.from(games.values()).sort((a, b) => b.copies - a.copies || a.game.localeCompare(b.game));
}

/** Items that can be sold without a current price. @param kept Older prices that still count until they're stale */
export function getUnpriced(items: InventoryItem[], prices: ItemPriceMap, kept: Record<string, KeptPrice>): InventoryItem[] {
    const now = Date.now();
    return items.filter(({hash, assets}) => prices[hash] === undefined
        && (!kept[hash] || isStale(kept[hash], now))
        && assets.some(({isMarketable}) => isMarketable));
}
