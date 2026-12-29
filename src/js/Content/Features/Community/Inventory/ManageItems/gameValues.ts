import type {InventoryItem} from "@Background/Modules/Inventory/_types";
import {countCopies} from "@Content/Features/Community/Inventory/ManageItems/itemList";
import type {ItemPriceMap} from "@Content/Modules/Market/ItemPrices";

export interface GameValue {
    appid: number,
    game: string,
    items: InventoryItem[], // only the ones that can be sold
    copies: number,
    value: number,
    unloaded: InventoryItem[], // no price yet
    unlisted: number // copies of items that nobody is selling
}

/** Most copies first, those games give the most prices for a request */
export default function getGameValues(items: InventoryItem[], prices: ItemPriceMap): GameValue[] {
    const games: Map<number, GameValue> = new Map();
    for (const item of items) {
        const copies = countCopies(item, {marketableOnly: true});
        if (copies === 0) {
            continue;
        }

        let game = games.get(item.appid);
        if (!game) {
            game = {appid: item.appid, game: item.game, items: [], copies: 0, value: 0, unloaded: [], unlisted: 0};
            games.set(item.appid, game);
        }
        game.items.push(item);
        game.copies += copies;

        const price = prices[item.hash];
        if (price === undefined) {
            game.unloaded.push(item);
        } else if (price === null) {
            game.unlisted += copies;
        } else {
            game.value += price * copies;
        }
    }
    return Array.from(games.values()).sort((a, b) => b.copies - a.copies || a.game.localeCompare(b.game));
}
