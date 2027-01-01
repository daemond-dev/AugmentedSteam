import LocalStorage from "@Core/Storage/LocalStorage";

/** When the user made a booster pack or accepted a trade. Items that were loaded before that are loaded once more, see InventoryApi. */
export default class ItemChanges {

    static async add(...steamIds: string[]): Promise<void> {
        const now = Date.now();
        await LocalStorage.set("items_changed", {
            ...await LocalStorage.get("items_changed"),
            ...Object.fromEntries(steamIds.map(steamId => [steamId, now]))
        });
    }
}
