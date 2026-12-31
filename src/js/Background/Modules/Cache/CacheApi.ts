import IndexedDB from "@Background/Db/IndexedDB";
import type MessageHandlerInterface from "@Background/MessageHandlerInterface";
import LocalStorage from "@Core/Storage/LocalStorage";
import {EAction} from "@Background/EAction";
import {Unrecognized} from "@Background/background";

export default class CacheApi implements MessageHandlerInterface{

    private async clearCache(): Promise<void> {
        await LocalStorage.remove(
            "currency",
            "inventory",
            "market_bids",
            "buy_orders",
            "item_prices",
            "gem_values",
            "gem_type_values",
            "set_prices",
            "card_values",
            "gem_items",
            "item_gems",
            "item_gem_types",
            "unknown_item_gems",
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
                return this.clearCache();
            }
        }

        return Unrecognized;
    }
}
