import TimeUtils from "@Core/Utils/TimeUtils";
import LocalStorage, {type LocalStorageSchema} from "@Core/Storage/LocalStorage";

const LockName = "as_inventory"; // the same as for the items, a load can be about to save them
const MaxAge = 30 * 24 * 60 * 60 * 1000;
const OrderMaxAge = 60 * 60 * 1000;

type KeptItems = LocalStorageSchema["kept_items"];

/** @param isCurrencyOnly The items and orders stay where they are */
async function keep(isCurrencyOnly: boolean = false): Promise<void> {
    const inventory = isCurrencyOnly ? undefined : await LocalStorage.get("inventory");
    const placed = isCurrencyOnly ? undefined : await LocalStorage.get("buy_orders_placed");
    const currency = await LocalStorage.get("currency");
    const user = await LocalStorage.get("cachedUser"); // still the one from before
    // A currency that isn't from the wallet is a guess
    const wallet = user && user !== "0" && currency && currency.data === await LocalStorage.get("wallet_currency")
        ? {user, currency}
        : null;
    if (!inventory && !placed && !wallet) {
        return; // nobody was signed in, the ones from before that are kept already
    }
    const now = Date.now();
    const kept: KeptItems = Object.fromEntries(
        Object.entries(await LocalStorage.get("kept_items") ?? {}).filter(([, {keptAt}]) => keptAt > now - MaxAge)
    );
    if (inventory) {
        kept[inventory.steamId] = {...kept[inventory.steamId], keptAt: now, inventory};
    }
    if (placed) {
        kept[placed.steamId] = {...kept[placed.steamId], keptAt: now, placed: placed.times};
    }
    if (wallet) {
        kept[wallet.user] = {...kept[wallet.user], keptAt: now, currency: wallet.currency};
    }
    await LocalStorage.set("kept_items", kept);
}

/** It's removed as soon as a page opens signed out or with another account, which is before the rest */
export async function keepCurrency(): Promise<void> {
    await navigator.locks.request(LockName, () => keep(true)).catch(e => console.error(e));
}

/** As old as they were, every page that shows the items or sells one goes by the time they were loaded */
async function restore(steamId: string): Promise<void> {
    const {[steamId]: kept, ...others} = await LocalStorage.get("kept_items") ?? {};
    if (kept?.inventory) {
        await LocalStorage.set("inventory", kept.inventory);
        // The database with the counts is empty now. It's filled from the items when a page asks for one.
        await LocalStorage.set("inventory_counts", {steamId, retryAfter: 0});
    }
    if (kept?.placed) {
        await LocalStorage.set("buy_orders_placed", {steamId, times: kept.placed});
    }
    if (kept?.currency && !TimeUtils.isInPast(kept.currency.expiry)) {
        await LocalStorage.set("currency", kept.currency);
        await LocalStorage.set("wallet_currency", kept.currency.data);
    }
    if (kept) {
        await LocalStorage.set("kept_items", others);
    }

    const orders = (await LocalStorage.get("buy_orders_others"))?.[steamId];
    if (orders) {
        await LocalStorage.set("buy_orders", {
            steamId,
            orders: orders.orders,
            loadedAt: orders.loadedAt,
            expiry: orders.expiry ?? orders.loadedAt + OrderMaxAge
        });
    }
}

/**
 * What's saved about the items, buy orders and wallet is about one account. This puts it aside, and brings back what was put aside for the next one.
 * Sends nothing.
 * Everything is put aside before it's removed, so that nothing has to be loaded again when this account signs in later.
 * @param clear Removes what's saved
 * @param steamId The account that comes next, null when nobody is signed in
 */
export default async function swapItems(clear: () => Promise<void>, steamId: string|null): Promise<void> {
    await navigator.locks.request(LockName, async () => {
        try {
            await keep();
        } catch (e) {
            console.error(e); // no room for it, then it's loaded again
        }
        await clear();
        if (steamId) {
            await restore(steamId);
            await LocalStorage.set("cachedUser", steamId); // the currency is this account's now, a second tab can be about to do the same
        }
    });
}
