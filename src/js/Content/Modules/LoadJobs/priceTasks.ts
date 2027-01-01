import type {InventoryItem} from "@Background/Modules/Inventory/_types";
import type {LoadTask} from "@Content/Modules/LoadJobs/types";
import ItemPrices from "@Content/Modules/Market/ItemPrices";
import {SackHash} from "@Content/Modules/Market/sackHash";

/** Lowest listings of the user's items */
export default function getPriceTasks(items: InventoryItem[], setSizes: Map<number, number>): LoadTask[] {
    const tasks: LoadTask[] = ItemPrices.getSearches(items, setSizes).map(search => ({type: "prices", search}));
    // Last, so that a failure doesn't hold up the games
    return items.some(({hash}) => hash === SackHash) ? [...tasks, {type: "ownSack"}] : tasks;
}
