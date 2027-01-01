import IndexedDB from "@Background/Db/IndexedDB";
import type MessageHandlerInterface from "@Background/MessageHandlerInterface";
import LocalStorage from "@Core/Storage/LocalStorage";
import swapItems from "@Background/Modules/Cache/keepItems";
import keepOrdersOfOthers from "@Content/Modules/Market/keepOrdersOfOthers";
import {EAction} from "@Background/EAction";
import {Unrecognized} from "@Background/background";

export default class CacheApi implements MessageHandlerInterface{

    /**
     * @param isManual Also what isn't about one account, which is otherwise kept when another one signs in or nobody is.
     * Saved prices say their currency, see keepBidsIn for the bids.
     * @param steamId The account that comes next, null when nobody is signed in. Without it, it's the one that was saved last.
     */
    private async clearCache(isManual: boolean, steamId?: string|null): Promise<void> {
        if (isManual) {
            await LocalStorage.remove(
                "gem_values",
                "card_gems",
                "gem_type_values",
                "item_gems",
                "item_gem_types",
                "unknown_item_gems",
                "market_bids",
                "market_bids_others",
                "sack_listing",
                "item_prices",
                "set_prices",
                "card_values",
                "card_prices",
                "card_names",
                "gem_items",
                "gem_foils",
                "sold_counts",
                "sales_history",
                "missing_items",
                "craftable_games",
                "craftable_packs",
                "trade_links",
                "gem_transfer",
                "main_account",
                "items_changed",
                "items_retry_failed",
                "buy_orders",
                "buy_orders_others",
                "listed_items",
                "sell_listings",
                "badge_levels_others",
                "kept_items",
                "currency",
                "wallet_currency",
                "inventory",
                "buy_orders_placed",
                "bought_items",
                "badge_visits",
                "badge_costs",
                "load_jobs",
                "load_tasks"
            );
        }
        await keepOrdersOfOthers(); // before they're removed, what this account ordered matters to the next one

        const next = steamId === undefined ? (await LocalStorage.get("login"))?.steamId ?? null : steamId;
        await swapItems(() => this.removeSaved(), isManual ? null : next);
    }

    private async removeSaved(): Promise<void> {
        await LocalStorage.remove(
            "currency",
            "wallet_currency",
            "inventory",
            "inventory_counts", // without the items it says that they were too many to save
            "buy_orders",
            "buy_orders_placed",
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
                return this.clearCache(message.params?.isManual === true, message.params?.steamId);
            }
        }

        return Unrecognized;
    }
}
