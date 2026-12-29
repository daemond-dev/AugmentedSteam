import type {InventoryItem} from "@Background/Modules/Inventory/_types";

/** Items without the given copy, and without its item when that was the last one */
export default function withoutAsset(items: InventoryItem[], id: string): InventoryItem[] {
    const result: InventoryItem[] = [];
    for (const item of items) {
        const assets = item.assets.filter(asset => asset.id !== id);
        if (assets.length === item.assets.length) {
            result.push(item);
        } else if (assets.length > 0) {
            result.push({...item, assets});
        }
    }
    return result;
}
