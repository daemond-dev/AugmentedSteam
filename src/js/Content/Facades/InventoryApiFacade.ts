import Background from "@Core/Background";
import {EAction} from "@Background/EAction";
import type {InventorySummary, ItemCountsResponse} from "@Background/Modules/Inventory/_types";

export default class InventoryApiFacade {

    static getItemCounts(hashes: string[]): Promise<ItemCountsResponse> {
        return Background.send(EAction.Inventory_GetItemCounts, {hashes});
    }

    static getItems(refresh: boolean): Promise<InventorySummary> {
        return Background.send(EAction.Inventory_GetItems, {refresh});
    }

    /**
     * Keeps an item that was sold or used up out of the saved items
     * @param hash Of its market page, for the counts on market pages when the items themselves couldn't be saved
     */
    static removeAsset(steamId: string, id: string, hash?: string): Promise<void> {
        return Background.send(EAction.Inventory_RemoveAsset, {steamId, id, hash});
    }
}
