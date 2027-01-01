import Feature from "@Content/Modules/Context/Feature";
import type Context from "@Content/Modules/Context/Context";
import DOMHelper from "@Content/Modules/DOM/DOMHelper";
import BuyOrders from "@Content/Modules/Market/BuyOrders";
import MarketPageData from "@Content/Modules/Market/MarketPageData";
import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
import Settings from "@Core/Storage/Settings.svelte";

/** On the window, after the saved list could have changed */
export const OrdersChanged = "as_ordersChanged";

type OrderEvent = {
    type: "created",
    id: string,
    appid: number,
    marketHash: string,
    total: number,
    quantity: number,
    currency: number
}|{
    type: "cancelled",
    id: string
}|{
    type: "bought",
    id: string,
    remaining: number|null, // null when Steam only says how many were bought
    bought: number,
    isClosed?: boolean // the rest won't be bought
};

/** Keeps the saved buy orders up to date with what happens on Steam's market pages, without sending anything */
export default class FBuyOrders extends Feature<Context> {

    #queue: Promise<void> = Promise.resolve();

    override async isEnabled(): Promise<boolean> {
        return Settings.misc_community;
    }

    override async apply(): Promise<void> {
        if (!this.context.user.isSignedIn) {
            this.message("Not signed in");
            return;
        }

        document.addEventListener("as_buyOrder", e => {
            const event = JSON.parse((e as CustomEvent<string>).detail) as OrderEvent;
            // One after another, an order can be filled right after it's placed
            this.#queue = this.#queue.then(() => this.#handle(event)).catch(e => console.error(e)).then(() => this.#report());
        });
        DOMHelper.insertScript("scriptlets/Community/Market/buyOrders.js");

        this.#queue = this.#queue.then(() => this.#saveFromPage()).catch(e => console.error(e)).then(() => this.#report());
    }

    #report(): void {
        window.dispatchEvent(new Event(OrdersChanged));
    }

    async #saveFromPage(): Promise<void> {
        const {steamId} = this.context.user;
        const loadedAt = await MarketPageData.getLoadedAt();
        const all = await MarketPageData.getAllBuyOrders();
        if (all) {
            await BuyOrders.saveFromList(steamId, all.map(order => BuyOrders.parse(order)), loadedAt);
            return;
        }
        const item = await MarketPageData.getItemBuyOrders();
        if (item) {
            await BuyOrders.saveFromItemPage(
                steamId, item.appid, item.marketHash, item.orders.map(order => BuyOrders.parse(order)), loadedAt
            );
        }
    }

    async #handle(event: OrderEvent): Promise<void> {
        const {steamId} = this.context.user;
        if (event.type === "created") {
            const {id, appid, marketHash, total, quantity, currency} = event;
            await BuyOrders.add(steamId, {
                id,
                appid,
                marketHash,
                price: Math.round(total / quantity),
                quantity,
                currency: CurrencyManager.currencyIdToCode(currency)
            });
        } else if (event.type === "cancelled") {
            await BuyOrders.remove(steamId, event.id);
        } else {
            const {id, remaining, bought, isClosed = false} = event;
            await BuyOrders.setProgress(steamId, id, {remaining, bought, isClosed});
        }
    }
}
