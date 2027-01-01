import IndexedDB from "@Background/Db/IndexedDB";
import Api from "@Background/Modules/Api";
import type MessageHandlerInterface from "@Background/MessageHandlerInterface";
import {
    ContextId,
    ItemType,
    type ItemCountsResponse,
    type InventoryData,
    type InventoryResponse,
    type InventorySummary
} from "@Background/Modules/Inventory/_types";
import {EAction} from "@Background/EAction";
import LocalStorage from "@Core/Storage/LocalStorage";
import Errors from "@Core/Errors/Errors";
import {getCurrentAccount} from "@Content/Modules/Market/OtherAccountError";
import SteamQueue from "@Content/Modules/Market/SteamQueue";
import summarizeInventory, {getListedItems} from "@Background/Modules/Inventory/summarizeInventory";
import checkLockTimes from "@Background/Modules/Inventory/checkLockTimes";
import withoutAsset from "@Background/Modules/Inventory/withoutAsset";
import {Unrecognized} from "@Background/background";

const RetryDelay = 15 * 60 * 1000;
const LockName = "as_inventory";
const PageDelay = 4000;
const CountsAge = 10 * 365 * 24 * 60 * 60; // in seconds

export default class InventoryApi extends Api implements MessageHandlerInterface {

    private loading: {steamId: string, summary: Promise<InventorySummary>}|null = null;

    /** Sold or used up since the running load started, its pages can still have them */
    private removedAssets: Set<string> = new Set();

    constructor() {
        super("https://steamcommunity.com/");
    }

    private async loadInventory(steamId: string, contextId: number): Promise<InventoryData> {
        const data: InventoryData = {assets: [], descriptions: []};

        const url = new URL(`/inventory/${steamId}/753/${contextId}`, "https://steamcommunity.com/");
        url.searchParams.set("l", "english");
        url.searchParams.set("count", "2000");

        let hasMoreItems = false;
        do {
            if (hasMoreItems) {
                // Between these pages only. In the queue it would start again with each request of a page that loads prices.
                await new Promise(resolve => setTimeout(resolve, PageDelay));
                if (!await this.isSignedIn(steamId)) {
                    throw new Error("Another account signed in while the items were loading");
                }
            }
            const result: InventoryResponse|null = await SteamQueue.run(() => this.loadPage(url));

            if (!result?.success) {
                // Saving only a part would show too few copies for an hour
                throw new Error(`Could not retrieve Inventory 753/${contextId}`);
            }

            data.assets.push(...result.assets ?? []);
            data.descriptions.push(...result.descriptions ?? []);

            hasMoreItems = Boolean(result.more_items && result.last_assetid);
            if (hasMoreItems) {
                url.searchParams.set("start_assetid", result.last_assetid!);
            }
        } while (hasMoreItems);

        return data;
    }

    private async loadPage(url: URL): Promise<InventoryResponse|null> {
        const response = await fetch(url, {credentials: "include"});

        if (!response.ok) {
            if (response.status === 403) {
                throw new Errors.LoginError("community");
            }

            throw new Errors.HTTPError(response.status, response.statusText);
        }

        return response.json();
    }

    private async isSignedIn(steamId: string): Promise<boolean> {
        return await getCurrentAccount() === steamId;
    }

    /** Only what's saved for each account apart. The rest is about the one that's signed in now. */
    private async keepAside(summary: InventorySummary): Promise<void> {
        const kept = await LocalStorage.get("kept_items");
        await LocalStorage.set("kept_items", {
            ...kept,
            [summary.steamId]: {...kept?.[summary.steamId], keptAt: Date.now(), inventory: summary}
        });
    }

    private async load(steamId: string): Promise<InventorySummary> {
        this.removedAssets.clear();
        const startedAt = Date.now();
        const data = await this.loadInventory(steamId, ContextId.CommunityItems);
        const assetCount = data.assets.length;

        return await navigator.locks.request(LockName, async () => {
            data.assets = data.assets.filter(({assetid}) => !this.removedAssets.has(assetid));
            const summary: InventorySummary = {steamId, items: summarizeInventory(data), loadedAt: Date.now(), startedAt, assetCount};

            const isCurrent = await this.isSignedIn(steamId);
            if (isCurrent) {
                await this.saveCounts(summary);
            }
            await this.saveSaleEvents(summary);
            await this.saveListed(steamId, data).catch(e => console.error(e)); // the items work without it
            await checkLockTimes(steamId, summary.items, startedAt).catch(e => console.error(e));
            if (!isCurrent) {
                await this.keepAside(summary).catch(e => console.error(e)); // no room for it, then it's loaded again
                return summary;
            }
            try {
                await this.saveItems(summary);
            } catch (e) {
                // Too large to save, it can still be shown
                console.error(e);
                await LocalStorage.remove("inventory");
            }
            return summary;
        });
    }

    private async saveItems(summary: InventorySummary): Promise<void> {
        try {
            await LocalStorage.set("inventory", summary);
        } catch (e) {
            if (!await LocalStorage.get("kept_items")) {
                throw e;
            }
            await LocalStorage.remove("kept_items"); // these come first, the items of the other accounts can be loaded again
            await LocalStorage.set("inventory", summary);
        }
    }

    private async saveCounts({steamId, items}: InventorySummary): Promise<void> {
        await IndexedDB.replaceAll("inv", items.map(item => [
            item.hash,
            item.assets.reduce((sum, asset) => sum + asset.amount, 0)
        ]));
        // The database empties a store when its time is up, these stay until the items are loaded again
        await IndexedDB.setStoreExpiry("inv", CountsAge);
        await LocalStorage.set("inventory_counts", {steamId, retryAfter: 0});
    }

    /** The same reply marks what's up for sale. Kept for each account, so that two of them don't list the same thing unnoticed. */
    private async saveListed(steamId: string, data: InventoryData): Promise<void> {
        const saved = await LocalStorage.get("listed_items");
        await LocalStorage.set("listed_items", {...saved, [steamId]: {loadedAt: Date.now(), items: getListedItems(data)}});
    }

    /** Keeps market pages from showing a gem cost for sale cards that aren't in SaleAppids yet */
    private async saveSaleEvents({items}: InventorySummary): Promise<void> {
        const saved = await LocalStorage.get("sale_events") ?? [];
        const appids = new Set(saved);
        for (const {appid, type, isEvent} of items) {
            if (isEvent && type === ItemType.TradingCard) {
                appids.add(appid);
            }
        }
        if (appids.size !== saved.length) {
            await LocalStorage.set("sale_events", Array.from(appids));
        }
    }

    /** Loads the inventory once, even when several pages ask for it at the same time */
    private loadOnce(steamId: string): Promise<InventorySummary> {
        if (this.loading?.steamId !== steamId) {
            const loading = {
                steamId,
                summary: this.load(steamId).finally(() => {
                    if (this.loading === loading) {
                        this.loading = null;
                    }
                })
            };
            this.loading = loading;
        }
        return this.loading!.summary;
    }

    /**
     * @param refresh Without it, saved items are returned no matter how old they are,
     * unless they're being loaded right now or they changed since, see ItemChanges
     */
    private async getItems(refresh: boolean): Promise<InventorySummary> {
        const steamId = await getCurrentAccount();
        if (!steamId) {
            throw new Errors.LoginError("community");
        }

        if (!refresh) {
            const saved = await LocalStorage.get("inventory");
            if (saved?.steamId === steamId) {
                if (this.loading?.steamId === steamId) {
                    return this.loading.summary.catch(() => saved);
                }
                const changedAt = (await LocalStorage.get("items_changed"))?.[steamId] ?? 0;
                const failedAt = await LocalStorage.get("items_retry_failed") ?? 0;
                if (changedAt <= (saved.startedAt ?? saved.loadedAt) || Math.abs(Date.now() - failedAt) < RetryDelay) {
                    return saved;
                }
                return this.loadOnce(steamId).catch(async e => {
                    console.error(e);
                    await LocalStorage.set("items_retry_failed", Date.now()); // every page that opens asks for the items
                    return saved;
                });
            }
        }
        return this.loadOnce(steamId);
    }

    /** @param hash Of the item's market page. Without it the counts stay as they are when the items were too many to save. */
    private async removeAsset(steamId: string, id: string, hash?: string): Promise<void> {
        this.removedAssets.add(id);
        await navigator.locks.request(LockName, async () => {
            const saved = await LocalStorage.get("inventory");
            if (!saved) {
                // Too many items to save, see load(). The counts were saved and nothing else corrects them before the next load.
                const count = hash && (await LocalStorage.get("inventory_counts"))?.steamId === steamId
                    ? await IndexedDB.get("inv", hash)
                    : undefined;
                if (hash && count) {
                    await IndexedDB.put("inv", count - 1, hash);
                }
                return;
            }
            const item = saved?.items.find(({assets}) => assets.some(asset => asset.id === id));
            if (saved?.steamId !== steamId || !item) {
                return;
            }

            if (item.assets.some(asset => asset.id === id && asset.amount > 1)) {
                this.removedAssets.delete(id); // the rest of the stack is still there
            }
            await LocalStorage.set("inventory", {...saved, items: withoutAsset(saved.items, id)});
            // Market pages show how many the user has
            await IndexedDB.put("inv", item.assets.reduce((sum, asset) => sum + asset.amount, -1), item.hash);
        });
    }

    /**
     * Only what's saved, whatever its age. Counting isn't worth loading every item for, that happens when the user asks for the items.
     * Sales and gems made here keep the counts current, trades and market buys only show after the next load.
     */
    private async getItemCounts(hashes: string[]): Promise<ItemCountsResponse> {
        const steamId = await getCurrentAccount();
        const saved = await LocalStorage.get("inventory_counts");

        if (!steamId) {
            console.warn("Must be signed in to access Inventory");
            await IndexedDB.clear("inv");
            return {};
        }

        if (saved?.steamId !== steamId) {
            return {}; // none saved, or another account's
        }

        // An older version let the counts expire after an hour, which empties them. The saved items have the same numbers.
        if (await IndexedDB.isStoreExpired("inv")) {
            const items = await LocalStorage.get("inventory");
            if (items?.steamId !== steamId) {
                return {};
            }
            await navigator.locks.request(LockName, () => this.saveCounts(items));
        }

        return Object.fromEntries(await Promise.all(hashes.map(async hash => {
            const value = await IndexedDB.get("inv", hash);
            return [hash, value ?? 0];
        })));
    }

    handle(message: any): typeof Unrecognized|Promise<any> {

        switch(message.action) {
            case EAction.Inventory_GetItemCounts:
                return this.getItemCounts(message.params.hashes);

            case EAction.Inventory_GetItems:
                return this.getItems(message.params.refresh);

            case EAction.Inventory_RemoveAsset:
                return this.removeAsset(message.params.steamId, message.params.id, message.params.hash);
        }

        return Unrecognized;
    }
}
