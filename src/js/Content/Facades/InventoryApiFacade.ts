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
}
