import self_ from "./FTradeInventory.svelte";
import type CTradeOffer from "@Content/Features/Community/TradeOffer/CTradeOffer";
import Feature from "@Content/Modules/Context/Feature";
import {MountTargetError} from "@Core/Errors/Errors";
import LocalStorage from "@Core/Storage/LocalStorage";
import {mount} from "svelte";

const LimitedKey = "as_trade_limited_until";

/**
 * Shows what tradeInventory.js has loaded. That script runs in the page and does the loading.
 */
export default class FTradeInventory extends Feature<CTradeOffer> {

    // The page's script always runs, so what it does has to be visible too
    override async isEnabled(): Promise<boolean> {
        return true;
    }

    override async apply(): Promise<void> {
        const target = document.querySelector("#inventory_box .trade_box_contents");
        const inventories = target?.querySelector("#inventories");
        if (!target || !inventories) {
            throw new MountTargetError("#inventories");
        }

        // Both sides stop sending requests when Steam limits either of them
        const getUntil = () => Number(localStorage.getItem(LimitedKey) ?? 0);
        document.addEventListener("as_trade_limited", () => {
            LocalStorage.set("steam_cooldown", getUntil());
        });
        const shared = await LocalStorage.get("steam_cooldown") ?? 0;
        if (shared > getUntil()) {
            localStorage.setItem(LimitedKey, String(shared));
        } else if (getUntil() > Math.max(shared, Date.now())) {
            await LocalStorage.set("steam_cooldown", getUntil()); // the page's first request can be limited before this runs
        }

        let anchor: Element = inventories;
        while (anchor.parentElement !== target) {
            anchor = anchor.parentElement!;
        }
        mount(self_, {target, anchor}); // above the items, the small screen layout has no end of the list to put it at
    }
}
