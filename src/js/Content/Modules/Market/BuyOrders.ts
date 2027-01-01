import RequestData from "@Content/Modules/Data/RequestData";
import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
import SteamQueue, {BulkDelay} from "@Content/Modules/Market/SteamQueue";
import MarketBids from "@Content/Modules/Market/MarketBids";
import MarketPageData from "@Content/Modules/Market/MarketPageData";
import {isSameAccount, requireSameAccount} from "@Content/Modules/Market/OtherAccountError";
import Purchases, {type OrderProgress} from "@Content/Modules/Market/Purchases";
import keepOrdersOfOthers, {OrdersLock} from "@Content/Modules/Market/keepOrdersOfOthers";
import LocalStorage from "@Core/Storage/LocalStorage";

export interface TBuyOrder {
    id: string,
    appid: number,
    marketHash: string,
    price: number, // of one item, in hundredths, even for currencies that don't use decimals
    quantity: number, // what's left to buy
    currency: string,
    placedAt?: number // when the user placed it with this browser. Missing when that isn't known.
}

/** How Steam's market pages describe an order */
export interface SteamBuyOrder {
    buy_orderid: string,
    appid: number,
    hash_name: string,
    price: number,
    quantity: string|number,
    quantity_remaining?: string|number,
    wallet_currency: number
}

interface OrderList {
    eResult: number,
    cTotal: number,
    rgItems: Array<{order: SteamBuyOrder}>
}

const PageSize = 50; // the same as on Steam's own list
const MaxPages = 20;
const MaxAge = 60 * 60 * 1000;
const PlacedMaxAge = 24 * 60 * 60 * 1000;

/**
 * The user's active buy orders. All of them come with one request (for every 50), saved for an hour.
 * What the user orders or cancels on Steam's pages is changed in the saved list, see FBuyOrders. That sends nothing.
 */
export default class BuyOrders {

    static parse(order: SteamBuyOrder): TBuyOrder {
        return {
            id: String(order.buy_orderid),
            appid: Number(order.appid),
            marketHash: order.hash_name,
            price: Number(order.price),
            quantity: Number(order.quantity_remaining ?? order.quantity),
            currency: CurrencyManager.currencyIdToCode(Number(order.wallet_currency))
        };
    }

    static async getSaved(steamId: string, maxAge: number = MaxAge): Promise<TBuyOrder[]|null> {
        const saved = await LocalStorage.get("buy_orders");
        return saved && saved.steamId === steamId && saved.expiry - MaxAge + maxAge > Date.now() ? saved.orders : null;
    }

    /** Whatever its age, to see what was changed in it */
    static async getLatest(steamId: string): Promise<TBuyOrder[]|null> {
        const saved = await LocalStorage.get("buy_orders");
        return saved?.steamId === steamId ? saved.orders : null;
    }

    /** When the list was loaded from Steam, not when it was last changed here */
    static async getLoadedAt(steamId: string): Promise<number|null> {
        const saved = await LocalStorage.get("buy_orders");
        return saved?.steamId === steamId ? saved.loadedAt ?? Math.max(0, saved.expiry - MaxAge) : null;
    }

    /** @param loadedAt Older than the last change: the list is only good for now, and loaded again the next time */
    private static async save(steamId: string, orders: TBuyOrder[], loadedAt: number): Promise<void> {
        let before: TBuyOrder[] = [];
        await this.change(async () => {
            if (!await isSameAccount(steamId)) {
                return; // this makes the account the current one
            }
            const changedAt = await LocalStorage.get("buy_orders_changed") ?? 0;
            await keepOrdersOfOthers(steamId);
            const saved = await LocalStorage.get("buy_orders");
            before = saved?.steamId === steamId ? saved.orders : (await LocalStorage.get("buy_orders_others"))?.[steamId]?.orders ?? [];
            await this.comparePurchases(steamId, before, orders, loadedAt);
            await LocalStorage.set("buy_orders", {
                steamId,
                loadedAt,
                orders: this.keepTimes(orders, before).filter(({quantity}) => quantity > 0),
                expiry: changedAt >= loadedAt ? 0 : loadedAt + MaxAge
            });
        });
        await this.forgetBids(before, orders, loadedAt - 1); // a bid from the same moment is somebody else's
    }

    /**
     * An order that was filled or cancelled could be the saved highest bid. The next one shouldn't be based on it,
     * and it would look like somebody else's. Sends nothing.
     * @param goneAt Bids loaded later stay
     */
    private static async forgetBids(before: TBuyOrder[], after: TBuyOrder[], goneAt: number): Promise<void> {
        const getKey = ({appid, marketHash, price, currency}: TBuyOrder) => JSON.stringify([appid, marketHash, price, currency]);
        const active = new Set(after.filter(({quantity}) => quantity > 0).map(getKey));
        for (const order of before) {
            if ((order.placedAt ?? 0) <= goneAt && !active.has(getKey(order))) {
                await MarketBids.forgetOwn(order, goneAt).catch(e => console.error(e)); // the orders are saved already
            }
        }
    }

    /** The list works without it */
    private static async comparePurchases(steamId: string, before: TBuyOrder[], after: TBuyOrder[], loadedAt: number, marketHash?: string): Promise<void> {
        await Purchases.compareLists(steamId, before, after, loadedAt, marketHash).catch(e => console.error(e));
    }

    private static async find(steamId: string, id: string): Promise<TBuyOrder|null> {
        return (await this.getLatest(steamId))?.find(order => order.id === id) ?? null;
    }

    /** A page opened with the back button can be older than the saved list */
    private static async isOutdated(loadedAt: number): Promise<boolean> {
        const changedAt = await LocalStorage.get("buy_orders_changed") ?? 0;
        const expiry = (await LocalStorage.get("buy_orders"))?.expiry ?? 0;
        return loadedAt <= Math.max(changedAt, expiry - MaxAge);
    }

    static async saveFromList(steamId: string, orders: TBuyOrder[], loadedAt: number): Promise<void> {
        if (!await this.isOutdated(loadedAt)) {
            await this.save(steamId, orders, loadedAt);
        }
    }

    static async saveFromItemPage(steamId: string, appid: number, marketHash: string, orders: TBuyOrder[], loadedAt: number): Promise<void> {
        if (!await this.isOutdated(loadedAt)) {
            const before = (await this.getLatest(steamId))?.filter(order => order.appid === appid && order.marketHash === marketHash) ?? [];
            await this.comparePurchases(steamId, before, orders, loadedAt, marketHash);
            // The parts of a page aren't loaded at the same moment. The bids on this one are from after the order was gone.
            const book = await MarketPageData.get<unknown>("orderbook", appid, marketHash);
            await this.update(
                steamId, saved => this.replaceItem(saved, appid, marketHash, orders), Math.min(loadedAt, book?.loadedAt ?? loadedAt) - 1
            );
        }
    }

    /** @param options.signal Stops before the next request, nothing is saved then. A part of the list would look like all of it. */
    static async getSavedOrFetch(steamId: string, maxAge: number = MaxAge, {signal}: {signal?: AbortSignal} = {}): Promise<TBuyOrder[]> {
        return await this.getSaved(steamId, maxAge)
            // Badge pages opened in several tabs at once share it
            ?? await navigator.locks.request("as_buy_orders_load", {signal}, async () => (
                await this.getSaved(steamId, maxAge) ?? await this.fetch(steamId, signal)
            ));
    }

    /** One for every 50 orders */
    static getRequests(orders: number): number {
        return Math.min(MaxPages, Math.max(1, Math.ceil(orders / PageSize)));
    }

    private static async fetch(steamId: string, signal?: AbortSignal): Promise<TBuyOrder[]> {
        const startedAt = Date.now();
        const orders: Map<string, TBuyOrder> = new Map();
        for (let page = 0; page < MaxPages; ++page) {
            const url = new URL("https://steamcommunity.com/market/actions");
            url.searchParams.set("q", "QueryMyBuyOrders");
            url.searchParams.set("qp", JSON.stringify([page * PageSize, PageSize, true])); // true: with the orders, not only their number

            // Most lists fit in one page, which shouldn't wait longer than any single request. The pages after it are a row of requests.
            const {data} = await SteamQueue.run(
                async () => {
                    await requireSameAccount(steamId);
                    return RequestData.getJson<{data: OrderList|null}>(url);
                },
                page === 0 ? {signal} : {delay: BulkDelay, signal}
            );
            if (data?.eResult !== 1 || !Array.isArray(data.rgItems)) {
                throw new Error("Steam didn't return the buy orders");
            }
            for (const {order} of data.rgItems) {
                orders.set(String(order.buy_orderid), this.parse(order));
            }
            if (data.rgItems.length === 0 || (page + 1) * PageSize >= data.cTotal) {
                break;
            }
        }

        const list = Array.from(orders.values());
        await requireSameAccount(steamId);
        await this.save(steamId, list, startedAt);
        return list;
    }

    private static async change(callback: () => Promise<void>): Promise<void> {
        await navigator.locks.request(OrdersLock, callback);
    }

    /** Steam doesn't say when an order was placed */
    private static keepTimes(orders: TBuyOrder[], before: TBuyOrder[]): TBuyOrder[] {
        const times = new Map(before.map(({id, placedAt}) => [id, placedAt]));
        return orders.map(order => {
            const placedAt = order.placedAt ?? times.get(order.id);
            return placedAt ? {...order, placedAt} : order;
        });
    }

    /**
     * Does nothing when there's no saved list, one order wouldn't make it complete. It's as old as it was before.
     * After another account was signed in, the list of this one is still with those of the others.
     * @param changedAt When an order that's left out by this was gone
     */
    private static async update(steamId: string, callback: (orders: TBuyOrder[]) => TBuyOrder[], changedAt: number): Promise<void> {
        let before: TBuyOrder[] = [];
        let after: TBuyOrder[] = [];
        const apply = (orders: TBuyOrder[]) => {
            before = orders;
            after = callback(orders).filter(({quantity}) => quantity > 0);
            return after;
        };
        await this.change(async () => {
            const saved = await LocalStorage.get("buy_orders");
            if (saved && saved.steamId === steamId) {
                await LocalStorage.set("buy_orders", {...saved, orders: apply(saved.orders)});
                return;
            }
            const others = await LocalStorage.get("buy_orders_others");
            const kept = others?.[steamId];
            if (kept) {
                await LocalStorage.set("buy_orders_others", {
                    ...others,
                    [steamId]: {...kept, orders: apply(kept.orders)}
                });
            }
        });
        await this.forgetBids(before, after, changedAt);
    }

    private static replaceItem(saved: TBuyOrder[], appid: number, marketHash: string, orders: TBuyOrder[]): TBuyOrder[] {
        const ids = new Set(orders.map(({id}) => id));
        return [
            ...saved.filter(order => !ids.has(order.id) && (order.appid !== appid || order.marketHash !== marketHash)),
            ...this.keepTimes(orders, saved)
        ];
    }

    /** For what the user just did. A list that's being loaded meanwhile can miss it. */
    private static async applyAction(steamId: string, callback: (orders: TBuyOrder[]) => TBuyOrder[]): Promise<void> {
        const changedAt = Date.now();
        await LocalStorage.set("buy_orders_changed", changedAt);
        await this.update(steamId, callback, changedAt);
    }

    /** Steam allows one order for each item */
    static async add(steamId: string, order: TBuyOrder): Promise<void> {
        const before = (await this.getLatest(steamId))?.filter(({id, marketHash}) => id !== order.id && marketHash === order.marketHash) ?? [];
        await this.comparePurchases(steamId, before, [], Date.now(), order.marketHash); // an older one has to be gone then
        await Purchases.addOrder(steamId, order).catch(e => console.error(e));
        await this.applyAction(steamId, saved => this.replaceItem(saved, order.appid, order.marketHash, [{...order, placedAt: Date.now()}]));
        if (order.appid === 753) {
            await this.change(async () => {
                const now = Date.now();
                const saved = await LocalStorage.get("buy_orders_placed");
                const recent = Object.entries(saved?.steamId === steamId ? saved.times : {}).filter(([, time]) => time > now - PlacedMaxAge);
                await LocalStorage.set("buy_orders_placed", {steamId, times: {...Object.fromEntries(recent), [order.marketHash]: now}});
            });
        }
    }

    /** An order at the lowest listing is filled within a second, so the saved list never has it for long */
    static async getPlacedSince(steamId: string, time: number): Promise<string[]> {
        const saved = await LocalStorage.get("buy_orders_placed");
        return saved?.steamId === steamId
            ? Object.entries(saved.times).filter(([, placedAt]) => placedAt >= time).map(([marketHash]) => marketHash)
            : [];
    }

    static async remove(steamId: string, id: string): Promise<void> {
        await Purchases.cancelOrder(steamId, id, await this.find(steamId, id)).catch(e => console.error(e));
        await this.applyAction(steamId, saved => saved.filter(order => order.id !== id));
    }

    static async setProgress(steamId: string, id: string, progress: OrderProgress): Promise<void> {
        const {remaining, bought, isClosed} = progress;
        const left = await Purchases.addProgress(steamId, id, progress, await this.find(steamId, id)).catch(e => {
            console.error(e);
            return null;
        });
        await this.applyAction(steamId, saved => saved.map(order =>
            order.id === id ? {...order, quantity: isClosed ? 0 : remaining ?? left ?? order.quantity - bought} : order
        ));
    }
}
