import IndexedDB from "@Background/Db/IndexedDB";
import type MessageHandlerInterface from "@Background/MessageHandlerInterface";
import LocalStorage from "@Core/Storage/LocalStorage";
import {EAction} from "@Background/EAction";
import {Unrecognized} from "@Background/background";

export default class CacheApi implements MessageHandlerInterface{

    /** @param isManual Also what's the same for every account, which is otherwise kept when another one signs in or nobody is */
    private async clearCache(isManual: boolean): Promise<void> {
        if (isManual) {
            await LocalStorage.remove(
                "gem_values",
                "gem_type_values",
                "item_gems",
                "item_gem_types",
                "unknown_item_gems"
            );
        }
        await LocalStorage.remove(
            "currency",
            "inventory",
            "market_bids",
            "buy_orders",
            "buy_orders_placed",
            "item_prices",
            "set_prices",
            "card_values",
            "gem_items",
            "sold_counts",
            "missing_items",
            // @ts-expect-error
            "market_stats", // deprecated entry, remove after some time
            "market_stats2"
        );

        await IndexedDB.clear(
            "inv",
            "earlyAccessAppids",
            "purchases2",
            "dynamicStore",
            "packages",
            "profiles",
            "rates",
            "collection",
            "waitlist",
            "itadImport",
            "workshopFileSizes",
            "reviews",
            "storeList",
            "storePageData",
            "expiries"
        );
    }

    handle(message: any): typeof Unrecognized|Promise<any> {

        switch (message.action) {
            case EAction.CacheClear: {
                return this.clearCache(message.params?.isManual === true);
            }
        }

        return Unrecognized;
    }
}
