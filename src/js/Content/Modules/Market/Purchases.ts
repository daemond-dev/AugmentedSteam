import type {TBuyOrder} from "@Content/Modules/Market/BuyOrders";
import LocalStorage from "@Core/Storage/LocalStorage";

const CommunityAppid = 753;
const Day = 24 * 60 * 60 * 1000;
const KeepAge = 9 * Day; // longer than anything bought stays trade locked

/** What Steam keeps an item from the market locked for. It isn't stated on a saved page, see checkLockTimes. */
export const LockAge = 7 * Day;

/** Copies one of the user's buy orders bought */
export interface Purchase {
    marketHash: string,
    copies: number,
    at: number,
    since?: number, // when Steam last said that these weren't bought yet, missing when that isn't known
    isCertain: boolean // false when an order was only seen to be gone, it can also be cancelled elsewhere. "at" is when that was seen then.
}

export interface OrderPurchases {
    marketHash: string,
    total: number|null, // copies ordered, null for an order from before this was saved
    left: number, // the fewest that were seen to be left
    changedAt: number,
    buys: Array<Omit<Purchase, "marketHash">>
}

/** What Steam says about an order after it was placed */
export interface OrderProgress {
    remaining: number|null, // null when Steam only says how many were bought
    bought: number, // by this order so far
    isClosed: boolean // with copies that weren't bought
}

/**
 * What the user bought on the market in the last days, of Steam items. The saved items don't have these copies before they're loaded again.
 * Kept by order, so that hearing about the same purchase twice doesn't count it twice. Sends nothing.
 */
export default class Purchases {

    static async get(steamId: string): Promise<Purchase[]> {
        const oldest = Date.now() - KeepAge;
        return Object.values((await LocalStorage.get("bought_items"))?.[steamId] ?? {})
            .flatMap(({marketHash, buys}) => buys.map(buy => ({marketHash, ...buy})))
            .filter(({at}) => at > oldest)
            .sort((a, b) => a.at - b.at);
    }

    private static async change(steamId: string, callback: (orders: Record<string, OrderPurchases>, now: number) => void): Promise<void> {
        await navigator.locks.request("as_bought_items", async () => {
            const now = Date.now();
            const saved = await LocalStorage.get("bought_items");
            const orders = Object.fromEntries(Object.entries(saved?.[steamId] ?? {}).filter(([, {changedAt}]) => changedAt > now - KeepAge));
            const before = JSON.stringify(orders);
            callback(orders, now);
            if (JSON.stringify(orders) !== before) {
                await LocalStorage.set("bought_items", {...saved, [steamId]: orders});
            }
        });
    }

    /** An order at the lowest listing is filled before any list has it */
    static async addOrder(steamId: string, {id, appid, marketHash, quantity}: TBuyOrder): Promise<void> {
        if (appid === CommunityAppid) {
            await this.change(steamId, (orders, now) => {
                orders[id] ??= {marketHash, total: quantity, left: quantity, changedAt: now, buys: []};
            });
        }
    }

    /**
     * @param saved The order as it's in the saved list, for one that was placed elsewhere
     * @returns The copies that are left to buy, null when nothing is recorded about the order
     */
    static async addProgress(steamId: string, id: string, {remaining, bought, isClosed}: OrderProgress, saved: TBuyOrder|null): Promise<number|null> {
        let result: number|null = null;
        await this.change(steamId, (orders, now) => {
            const order = orders[id] ?? (saved?.appid === CommunityAppid
                ? {marketHash: saved.marketHash, total: null, left: saved.quantity, changedAt: now, buys: []}
                : null);
            if (!order) {
                return;
            }
            // The saved list only says more about an order from before this was recorded
            const left = order.total === null ? Math.min(order.left, saved?.quantity ?? Infinity) : order.left;
            const known = order.buys.reduce((sum, buy) => sum + buy.copies, 0);
            let copies: number;
            if (isClosed || remaining === null) {
                copies = bought - known;
            } else {
                copies = order.total === null ? left - remaining : order.total - remaining - known;
            }
            copies = Math.min(left, copies);
            if (copies > 0) {
                order.buys.push({at: now, copies, isCertain: true, ...orders[id] && {since: order.changedAt}});
            }
            order.left = isClosed ? 0 : Math.min(left, remaining ?? left - Math.max(0, copies));
            order.changedAt = now;
            orders[id] = order;
            result = order.left;
        });
        return result;
    }

    static async cancelOrder(steamId: string, id: string, saved: TBuyOrder|null): Promise<void> {
        await this.change(steamId, (orders, now) => {
            const order = orders[id] ?? (saved?.appid === CommunityAppid ? {marketHash: saved.marketHash, total: null, buys: []} : null);
            if (order) {
                orders[id] = {...order, left: 0, changedAt: now};
            }
        });
    }

    /**
     * Orders that are gone or have fewer copies left than in the list before. They were filled, or cancelled in another browser.
     * @param loadedAt When Steam made the new list
     * @param marketHash When the lists are only about one item
     */
    static async compareLists(steamId: string, before: TBuyOrder[], after: TBuyOrder[], loadedAt: number, marketHash?: string): Promise<void> {
        const quantities = new Map(after.map(({id, quantity}) => [id, quantity]));
        const changed = before.filter(({id, appid, quantity, placedAt}) =>
            appid === CommunityAppid && (placedAt ?? 0) < loadedAt && (quantities.get(id) ?? 0) < quantity
        );
        await this.change(steamId, orders => {
            // Placed here while no list was saved, or left before Steam's page heard that it was filled
            for (const [id, order] of Object.entries(orders)) {
                if (order.left > 0 && order.changedAt < loadedAt && !quantities.has(id) && (!marketHash || order.marketHash === marketHash)) {
                    order.buys.push({at: loadedAt, copies: order.left, isCertain: false});
                    order.left = 0;
                    order.changedAt = loadedAt;
                }
            }
            for (const {id, marketHash, quantity} of changed) {
                const order = orders[id] ?? {marketHash, total: null, left: quantity, changedAt: loadedAt, buys: []};
                const left = quantities.get(id) ?? 0;
                const copies = Math.min(order.left, quantity) - left;
                if (copies > 0) {
                    order.buys.push({at: loadedAt, copies, isCertain: false});
                    order.left = left;
                    order.changedAt = loadedAt;
                    orders[id] = order;
                }
            }
        });
    }
}
