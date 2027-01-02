import {mount, unmount} from "svelte";
import self_ from "./FSellItem.svelte";
import type {InventoryItem} from "@Background/Modules/Inventory/_types";
import InventoryApiFacade from "@Content/Facades/InventoryApiFacade";
import {OrdersChanged} from "@Content/Features/Community/Market/FBuyOrders";
import type CMarket from "@Content/Features/Community/Market/CMarket";
import {MarketPage} from "@Content/Features/Community/Market/CMarket";
import BadgeVisits, {getPlainHash} from "@Content/Modules/Community/BadgeVisits";
import Feature from "@Content/Modules/Context/Feature";
import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
import MarketPageData from "@Content/Modules/Market/MarketPageData";
import {hasKnownFees} from "@Content/Modules/Market/profit";
import Purchases, {type Purchase} from "@Content/Modules/Market/Purchases";
import SelectorMap from "@Content/SelectorMap";
import LocalStorage from "@Core/Storage/LocalStorage";
import Settings from "@Core/Storage/Settings.svelte";

export interface OwnCopies {
    item: InventoryItem|null,
    loadedAt: number,
    bought: Purchase[] // since then, for certain
}

/**
 * Sells a copy on the item's own page. Steam's button opens the inventory instead, also for items the user doesn't have.
 * It stays when the items of this account were never loaded.
 */
export default class FSellItem extends Feature<CMarket> {

    #mounted: {component: Record<string, any>, node: HTMLElement}|null = null;
    #hash: string|null = null; // of the item #copies is about
    #copies: OwnCopies|null = null;

    override async isEnabled(): Promise<boolean> {
        return Settings.misc_community && this.context.user.isSignedIn;
    }

    override async apply(): Promise<void> {
        // Steam takes the price in the wallet's currency, whatever it's shown in
        const currency = await MarketPageData.getCurrency();
        if (!currency?.isWallet || currency.id !== CurrencyManager.getCurrencyInfo(CurrencyManager.storeCurrency).id) {
            this.message("The wallet's currency isn't known");
            return;
        }
        this.context.onPageUpdate.subscribe(() => this.#update(), true);
        document.addEventListener("visibilitychange", () => {
            if (document.visibilityState === "visible") {
                this.#load().catch(e => console.error(e));
            }
        });
        window.addEventListener(OrdersChanged, () => this.#updateBought().catch(e => console.error(e)));
    }

    #getSteamButton(): HTMLElement|null {
        return document.querySelector<HTMLElement>(SelectorMap.market.listing.sellColumn)
            ?.querySelector<HTMLElement>(":scope > a[href], :scope > button") ?? null;
    }

    async #read(refresh: boolean): Promise<OwnCopies|null> {
        const {steamId} = this.context.user;
        if (!refresh && (await LocalStorage.get("inventory"))?.steamId !== steamId) {
            return null; // would load all of them
        }
        const {items, loadedAt} = await InventoryApiFacade.getItems(steamId, refresh);
        const hash = this.#hash;
        return {item: items.find(item => item.hash === hash) ?? null, loadedAt, bought: hash === null ? [] : await this.#getBought(hash, loadedAt)};
    }

    async #getBought(hash: string, loadedAt: number): Promise<Purchase[]> {
        const {steamId} = this.context.user;
        // A badge page without the card was open later, so the copies from before that are gone
        const missingAt = (await BadgeVisits.getMissingTimes(steamId, parseInt(hash)))[getPlainHash(hash)] ?? 0;
        return (await Purchases.get(steamId)).filter(({marketHash, at, isCertain}) =>
            isCertain && marketHash === hash && at > Math.max(loadedAt, missingAt)
        );
    }

    /** Leaves the items alone, reading those can load them */
    async #updateBought(): Promise<void> {
        const hash = this.#hash;
        const copies = this.#copies;
        if (hash === null || !copies) {
            return;
        }
        const bought = await this.#getBought(hash, copies.loadedAt);
        if (copies === this.#copies) {
            this.#copies = {...copies, bought};
            this.#mounted?.component["update"](this.#copies);
        }
    }

    async #load(refresh: boolean = false): Promise<void> {
        const hash = this.#hash;
        if (hash === null) {
            return;
        }
        const copies = await this.#read(refresh);
        if (hash === this.#hash) {
            this.#copies = copies;
            this.#mounted?.component["update"](copies);
            this.#update();
        }
    }

    #update(): void {
        const {currentPage, appid, marketHash} = this.context;
        const hash = currentPage === MarketPage.Listing && appid === 753 && hasKnownFees(CurrencyManager.storeCurrency)
            ? decodeURIComponent(marketHash)
            : null;
        if (hash !== this.#hash) {
            this.#hash = hash;
            this.#copies = null;
            this.#unmount();
            this.#load().catch(e => console.error(e));
        }

        const button = this.#getSteamButton();
        if (!button) {
            return;
        }
        const display = this.#copies ? "none" : "";
        if (button.style.display !== display) { // it belongs to React, so it's only hidden
            button.style.display = display;
        }
        if (!this.#copies || this.#mounted?.node.isConnected) {
            return;
        }
        this.#unmount();

        const node = document.createElement("div");
        button.after(node);
        this.#mounted = {node, component: mount(self_, {target: node, props: {
            user: this.context.user,
            hash: hash!,
            buttonClass: button.className,
            initial: this.#copies,
            onload: (refresh: boolean) => this.#load(refresh)
        }}) as Record<string, any>};
    }

    #unmount(): void {
        if (this.#mounted) {
            unmount(this.#mounted.component);
            this.#mounted.node.remove();
            this.#mounted = null;
        }
    }
}
