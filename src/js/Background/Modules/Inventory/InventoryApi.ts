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
import SteamQueue from "@Content/Modules/Market/SteamQueue";
import summarizeInventory from "@Background/Modules/Inventory/summarizeInventory";
import {Unrecognized} from "@Background/background";

const PageDelay = 4000;

export default class InventoryApi extends Api implements MessageHandlerInterface {

    private loading: {steamId: string, summary: Promise<InventorySummary>}|null = null;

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
            const result: InventoryResponse|null = await SteamQueue.run(
                () => this.loadPage(url),
                {delay: hasMoreItems ? PageDelay : undefined}
            );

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

    private async load(steamId: string): Promise<InventorySummary> {
        const summary: InventorySummary = {
            steamId,
            items: summarizeInventory(await this.loadInventory(steamId, ContextId.CommunityItems)),
            loadedAt: Date.now()
        };

        await this.saveCounts(summary);
        await this.saveSaleEvents(summary);
        try {
            await LocalStorage.set("inventory", summary);
        } catch (e) {
            // Too large to save, it can still be shown
            console.error(e);
            await LocalStorage.remove("inventory");
        }
        return summary;
    }

    private async saveCounts({items}: InventorySummary): Promise<void> {
        await IndexedDB.replaceAll("inv", items.map(item => [
            item.hash,
            item.assets.reduce((sum, asset) => sum + asset.amount, 0)
        ]));
        await IndexedDB.setStoreExpiry("inv", 60*60);
    }

    /** Keeps market pages from showing a gem cost for sale cards that aren't in SaleAppids yet */
    private async saveSaleEvents({items}: InventorySummary): Promise<void> {
        const sets = await LocalStorage.get("card_sets") ?? {};
        for (const {appid, type, isEvent} of items) {
            if (isEvent && type === ItemType.TradingCard) {
                sets[appid] = {size: null, isCertain: true, expiry: null};
            }
        }
        await LocalStorage.set("card_sets", sets);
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

    /** @param refresh Without it, saved items are returned no matter how old they are */
    private async getItems(refresh: boolean): Promise<InventorySummary> {
        const login = await LocalStorage.get("login");
        if (!login?.steamId) {
            throw new Errors.LoginError("community");
        }

        if (!refresh) {
            const saved = await LocalStorage.get("inventory");
            if (saved?.steamId === login.steamId) {
                return saved;
            }
        }
        return this.loadOnce(login.steamId);
    }

    private async getItemCounts(hashes: string[]): Promise<ItemCountsResponse> {
        const isExpired = await IndexedDB.isStoreExpired("inv");
        if (isExpired) {
            const login = await LocalStorage.get("login");
            if (login?.steamId) {
                await this.loadOnce(login.steamId);
            } else {
                console.warn("Must be signed in to access Inventory");
                await IndexedDB.clear("inv");
            }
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
        }

        return Unrecognized;
    }
}
