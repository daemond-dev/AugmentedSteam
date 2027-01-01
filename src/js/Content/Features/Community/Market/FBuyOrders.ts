import Feature from "@Content/Modules/Context/Feature";
import type Context from "@Content/Modules/Context/Context";
import DOMHelper from "@Content/Modules/DOM/DOMHelper";
import type {IOrderBookResponse} from "@Content/Features/Community/Inventory/Components/MarketPrices";
import BuyOrders, {type SteamBuyOrder} from "@Content/Modules/Market/BuyOrders";
import MarketBids from "@Content/Modules/Market/MarketBids";
import ItemPrices from "@Content/Modules/Market/ItemPrices";
import MarketPageData from "@Content/Modules/Market/MarketPageData";
import type {TMarketSearchAsset} from "@Content/Modules/Market/MarketSearch";
import {isSameAccount} from "@Content/Modules/Market/OtherAccountError";
import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
import Settings from "@Core/Storage/Settings.svelte";

/** On the window, after the saved list could have changed */
export const OrdersChanged = "as_ordersChanged";

/** On the window, after Steam's page loaded other bids or listings for an item than before */
export const BidsChanged = "as_bidsChanged";

const CommunityAppid = 753;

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

/** What Steam's page loaded for itself */
type ReplyEvent = {
    type: "orderbook",
    params: [appid: number, marketHash: string],
    reply: IOrderBookResponse,
    startedAt: number
}|{
    type: "list",
    reply: {data?: {eResult: number, cTotal: number, rgItems?: Array<{order: SteamBuyOrder}>}|null},
    startedAt: number
}|{
    type: "search",
    reply: {data?: {eResult: number, results?: TMarketSearchAsset[]}|null},
    startedAt: number
};

/** Keeps the saved buy orders and bids up to date with what happens on Steam's market pages, without sending anything */
export default class FBuyOrders extends Feature<Context> {

    #queue: Promise<void> = Promise.resolve();
    #listed: Map<string, {order: SteamBuyOrder, loadedAt: number}> = new Map(); // of a list with several pages, until all were seen
    #listTotal: number = 0;

    override async isEnabled(): Promise<boolean> {
        return Settings.misc_community;
    }

    override async apply(): Promise<void> {
        if (!this.context.user.isSignedIn) {
            this.message("Not signed in");
            return;
        }

        document.addEventListener("as_buyOrder", e => {
            const event = JSON.parse((e as CustomEvent<string>).detail) as OrderEvent|ReplyEvent;
            if (event.type === "orderbook") {
                this.#saveBook(event).catch(e => console.error(e));
                return;
            }
            if (event.type === "search") {
                this.#savePrices(event.reply.data?.results ?? [], event.startedAt).catch(e => console.error(e));
                return;
            }
            // One after another, an order can be filled right after it's placed
            this.#queue = this.#queue
                .then(async () => {
                    if (!await isSameAccount(this.context.user.steamId)) {
                        return false;
                    }
                    return event.type === "list" ? this.#saveReply(event) : this.#handle(event).then(() => true);
                })
                .catch(e => {
                    console.error(e);
                    return true;
                })
                .then(hasChanged => hasChanged ? this.#report() : undefined);
        });
        DOMHelper.insertScript("scriptlets/Community/Market/buyOrders.js");
        MarketPageData.getSearchResults()
            .then(list => Promise.all(list.map(({results, loadedAt}) => this.#savePrices(results, loadedAt))))
            .catch(e => console.error(e));

        this.#queue = this.#queue.then(() => this.#saveFromPage()).catch(e => console.error(e)).then(() => this.#report());
    }

    #report(): void {
        window.dispatchEvent(new Event(OrdersChanged));
    }

    async #saveBook({params: [appid, marketHash], reply, startedAt}: ReplyEvent & {type: "orderbook"}): Promise<void> {
        if (await MarketBids.saveFromReply(Number(appid), marketHash, reply, startedAt)) {
            window.dispatchEvent(new Event(BidsChanged));
        }
    }

    /** Of a search on Steam's own page, which can be for any game */
    async #savePrices(results: TMarketSearchAsset[], loadedAt: number): Promise<void> {
        const currency = CurrencyManager.storeCurrency;
        const items = results.filter(({strHash, strMinSellSubtotal, eCurrency, asset_description: item}) =>
            /^\d+-/.test(strHash ?? "") && typeof strMinSellSubtotal === "string"
            && (item as {appid?: number}|undefined)?.appid === CommunityAppid
            && CurrencyManager.currencyIdToCode(eCurrency) === currency
        );
        if (items.length > 0) {
            await ItemPrices.saveFromSearch(items, loadedAt);
        }
    }

    /** @returns false when it isn't the whole list yet. A part would look like all of it. */
    async #saveReply({reply: {data}, startedAt}: ReplyEvent & {type: "list"}): Promise<boolean> {
        if (data?.eResult !== 1 || !Array.isArray(data.rgItems) || (data.rgItems.length === 0 && data.cTotal > 0)) {
            return false;
        }
        return this.#addToList(data.cTotal, data.rgItems.map(({order}) => order), startedAt);
    }

    async #addToList(total: number, orders: SteamBuyOrder[], loadedAt: number): Promise<boolean> {
        const add = () => orders.forEach(order => this.#listed.set(String(order.buy_orderid), {order, loadedAt}));
        if (total !== this.#listTotal) {
            this.#listed.clear();
            this.#listTotal = total;
        }
        add();
        if (this.#listed.size > total) { // some from before are gone
            this.#listed.clear();
            add();
        }
        if (this.#listed.size !== total) {
            return false;
        }
        const list = Array.from(this.#listed.values());
        this.#listed.clear(); // the next pages start a new one
        await BuyOrders.saveFromList(
            this.context.user.steamId, list.map(({order}) => BuyOrders.parse(order)), Math.min(loadedAt, ...list.map(({loadedAt}) => loadedAt))
        );
        return true;
    }

    async #saveFromPage(): Promise<void> {
        const {steamId} = this.context.user;
        const loadedAt = await MarketPageData.getLoadedAt();
        const all = await MarketPageData.getAllBuyOrders();
        if (all) {
            await BuyOrders.saveFromList(steamId, all.map(order => BuyOrders.parse(order)), loadedAt);
            return;
        }
        const first = await MarketPageData.getFirstBuyOrders();
        if (first) {
            await this.#addToList(first.total, first.orders, first.loadedAt);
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
