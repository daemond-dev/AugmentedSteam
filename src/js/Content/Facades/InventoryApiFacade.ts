import Background from "@Core/Background";
import {EAction} from "@Background/EAction";
import type {InventorySummary, ItemCountsResponse} from "@Background/Modules/Inventory/_types";
import OtherAccountError, {getCurrentAccount} from "@Content/Modules/Market/OtherAccountError";

export default class InventoryApiFacade {

    /** @param steamId Of the page that asks. There are none when another account signed in since it was opened. */
    static async getItemCounts(steamId: string, hashes: string[]): Promise<ItemCountsResponse> {
        return await getCurrentAccount() !== steamId ? {} : Background.send(EAction.Inventory_GetItemCounts, {hashes});
    }

    /**
     * @param steamId Of the page that asks
     * @throws OtherAccountError when another account signed in since it was opened, before anything is sent
     */
    static async getItems(steamId: string, refresh: boolean): Promise<InventorySummary> {
        const current = await getCurrentAccount();
        if (current && current !== steamId) {
            throw new OtherAccountError();
        }
        const summary = await Background.send<InventorySummary>(EAction.Inventory_GetItems, {refresh});
        if (summary.steamId !== steamId) { // it changed just now
            throw new OtherAccountError();
        }
        return summary;
    }

    /**
     * Keeps an item that was sold or used up out of the saved items
     * @param hash Of its market page, for the counts on market pages when the items themselves couldn't be saved
     */
    static removeAsset(steamId: string, id: string, hash?: string): Promise<void> {
        return Background.send(EAction.Inventory_RemoveAsset, {steamId, id, hash});
    }
}
