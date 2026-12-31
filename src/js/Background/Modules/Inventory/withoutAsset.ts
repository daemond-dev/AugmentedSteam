import type {InventoryItem} from "@Background/Modules/Inventory/_types";

/** Items without the given copy, or one less when it is a stack, and without its item when that was the last one */
export default function withoutAsset(items: InventoryItem[], id: string): InventoryItem[] {
    const result: InventoryItem[] = [];
    for (const item of items) {
        const assets = item.assets
            .map(asset => asset.id === id ? {...asset, amount: asset.amount - 1} : asset)
            .filter(({amount}) => amount > 0);
        if (item.assets.every(asset => asset.id !== id)) {
            result.push(item);
        } else if (assets.length > 0) {
            result.push({...item, assets});
        }
    }
    return result;
}
