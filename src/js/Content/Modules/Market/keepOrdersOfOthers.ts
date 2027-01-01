import LocalStorage from "@Core/Storage/LocalStorage";

/** For every change of buy_orders. Only shared between pages of one site, the background script has its own locks. */
export const OrdersLock = "as_buy_orders";

/**
 * buy_orders is about one account. When another one signs in, what the first one ordered is kept here,
 * so that the two don't bid against each other. Only read together with its age.
 * @param steamId The account that comes next, null when it isn't known
 */
export default async function keepOrdersOfOthers(steamId: string|null = null): Promise<void> {
    const saved = await LocalStorage.get("buy_orders");
    if (!saved || saved.steamId === steamId) {
        return;
    }
    const loadedAt = saved.loadedAt ?? saved.expiry - 60 * 60 * 1000; // an older version only saved when it expires
    await LocalStorage.set("buy_orders_others", {
        ...await LocalStorage.get("buy_orders_others"),
        [saved.steamId]: {orders: saved.orders, loadedAt, expiry: saved.expiry}
    });
}
