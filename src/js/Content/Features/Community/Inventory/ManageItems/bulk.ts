import {type InventoryAsset, type InventoryItem, ItemType} from "@Background/Modules/Inventory/_types";

export type BulkAction = "sell"|"gems";

/** Number of copies by market hash */
export type Selection = ReadonlyMap<string, number>;

export interface SelectedItem {
    item: InventoryItem,
    copies: number, // no more than what's possible
    assets: InventoryAsset[] // the ones that are possible, first the ones to use first
}

export interface Job {
    item: InventoryItem,
    assetId: string,
    value: number // what the user receives in hundredths, or gems
}

/** Copies the action works for */
export function getUsableAssets(item: InventoryItem, action: BulkAction): InventoryAsset[] {
    if (item.type === ItemType.Gems) {
        return []; // these come in stacks
    }
    if (action === "sell") {
        return item.assets.filter(asset => asset.isMarketable);
    }
    if (!item.gemAppid) {
        return [];
    }
    // Copies that can't be sold or traded are the ones to give up first
    const rank = (asset: InventoryAsset) => Number(asset.isMarketable) * 2 + Number(asset.isTradable);
    return item.assets.filter(({hasGems}) => hasGems !== false).sort((a, b) => rank(a) - rank(b));
}

export function canSelect(item: InventoryItem): boolean {
    return item.type !== ItemType.Gems && (Boolean(item.gemAppid) || item.assets.some(asset => asset.isMarketable));
}

/** Without the items that are gone by now */
export function countSelected(items: InventoryItem[], selection: Selection): number {
    return items.reduce((sum, {hash, assets}) => sum + Math.min(selection.get(hash) ?? 0, assets.length), 0);
}

export function getSelectedItems(items: InventoryItem[], selection: Selection, action: BulkAction): SelectedItem[] {
    const result: SelectedItem[] = [];
    for (const item of items) {
        const selected = selection.get(item.hash) ?? 0;
        if (selected > 0) {
            const assets = getUsableAssets(item, action);
            if (assets.length > 0) {
                result.push({item, assets, copies: Math.min(selected, assets.length)});
            }
        }
    }
    return result.sort((a, b) => a.item.game.localeCompare(b.item.game) || a.item.name.localeCompare(b.item.name));
}

export function withCopies(selection: Selection, changes: Iterable<[string, number]>): Selection {
    const result = new Map(selection);
    for (const [hash, copies] of changes) {
        if (copies > 0) {
            result.set(hash, copies);
        } else {
            result.delete(hash);
        }
    }
    return result;
}

/** Copies that disappeared could be the ones that were selected, it's safer to select too few */
export function withoutMissing(selection: Selection, before: InventoryItem[], after: InventoryItem[]): Selection {
    if (selection.size === 0) {
        return selection;
    }
    const ids = new Set(after.flatMap(({assets}) => assets.map(({id}) => id)));
    return withCopies(selection, before
        .filter(({hash}) => selection.has(hash))
        .map(({hash, assets}) => [hash, selection.get(hash)! - assets.filter(({id}) => !ids.has(id)).length]));
}
