import LocalStorage, {type LocalStorageSchema} from "@Core/Storage/LocalStorage";

const LockName = "as_inventory"; // the same as for the items, a load can be about to save them
const MaxAge = 30 * 24 * 60 * 60 * 1000;
const OrderMaxAge = 60 * 60 * 1000;

type KeptItems = LocalStorageSchema["kept_items"];

/** Before they're removed, so that nothing has to be loaded again when this account signs in later */
async function keep(): Promise<void> {
    const inventory = await LocalStorage.get("inventory");
    const placed = await LocalStorage.get("buy_orders_placed");
    if (!inventory && !placed) {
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
    await LocalStorage.set("kept_items", kept);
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
 * What's saved about the items and buy orders is about one account. This puts it aside, and brings back what was put aside for the next one.
 * Sends nothing.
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
        }
    });
}
