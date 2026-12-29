import type {InventoryItem} from "@Background/Modules/Inventory/_types";
import {getUsableAssets} from "@Content/Features/Community/Inventory/ManageItems/bulk";
import type {ItemPriceMap} from "@Content/Modules/Market/ItemPrices";
import {isWorthMoreAsGems} from "@Content/Modules/Market/profit";

export interface GemComparison {
    worthMore: ReadonlySet<string>, // market hashes
    /** Could be sold or turned into gems, but a price or gem value isn't loaded */
    notCompared: number
}

/**
 * Only uses what's saved already
 * @param sackPrice Lowest price of a Sack of Gems in hundredths, null when it isn't loaded
 */
export default function compareWithGems(
    items: InventoryItem[],
    prices: ItemPriceMap,
    gemValues: Record<string, number>,
    sackPrice: number|null
): GemComparison {
    const worthMore: Set<string> = new Set();
    let notCompared = 0;
    for (const item of items) {
        if (getUsableAssets(item, "sell").length === 0 || getUsableAssets(item, "gems").length === 0) {
            continue;
        }

        const price = prices[item.hash];
        const gems = gemValues[item.hash];
        if (price === null) {
            continue; // nobody is selling one, so there's no price to compare with
        }
        if (price === undefined || gems === undefined || sackPrice === null) {
            notCompared++;
        } else if (isWorthMoreAsGems(gems, Math.round(price * 100), sackPrice)) {
            worthMore.add(item.hash);
        }
    }
    return {worthMore, notCompared};
}
