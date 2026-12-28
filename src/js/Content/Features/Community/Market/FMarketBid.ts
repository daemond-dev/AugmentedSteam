import self_ from "./FMarketBid.svelte";
import Feature from "@Content/Modules/Context/Feature";
import {mount, unmount} from "svelte";
import SelectorMap from "@Content/SelectorMap";
import dynamicNode from "@Content/Modules/DOM/DynamicNode";
import RequestData from "@Content/Modules/Data/RequestData";
import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
import Price from "@Content/Modules/Currency/Price";
import {type IOrderBookData, parseOrderBookResponse} from "@Content/Features/Community/Inventory/Components/MarketPrices";
import SteamFacade from "@Content/Facades/SteamFacade";
import type {TReactQueryData} from "@Content/Features/_types";
import CMarket, {MarketPage} from "@Content/Features/Community/Market/CMarket";
import Settings from "@Core/Storage/Settings.svelte";

/**
 * Only for items sold as a commodity (cards, boosters, cases, ...), which have a single "Buy" button.
 * Items with individual listings use a different layout, without the buy column.
 */
export default class FMarketBid extends Feature<CMarket> {

    #mounted: self_|null = null;
    #handledForms: WeakSet<HTMLFormElement> = new WeakSet();

    override async isEnabled(): Promise<boolean> {
        return Settings.misc_community;
    }

    override async apply(): Promise<void> {
        if (!this.context.user.isSignedIn) {
            this.message("Not signed in");
            return;
        }

        this.context.onPageUpdate.subscribe(() => this.#onPageUpdate(), true);
    }

    #getBuyButton(): HTMLButtonElement|null {
        return document.querySelector<HTMLElement>(SelectorMap.market.listing.buyColumn)
            ?.querySelector<HTMLButtonElement>(":scope > button") ?? null;
    }

    // The purchase window is rendered inside the buy column
    #getForm(): HTMLFormElement|null {
        return document.querySelector<HTMLElement>(SelectorMap.market.listing.buyColumn)
            ?.querySelector<HTMLFormElement>(":scope > dialog form") ?? null;
    }

    #onPageUpdate(): void {
        this.#acceptTerms();

        const buyButton = this.#getBuyButton();
        if (this.context.currentPage !== MarketPage.Listing || !buyButton) {
            return;
        }

        // Change the text node itself, it belongs to React
        const label = buyButton.firstChild;
        if (label?.nodeType === Node.TEXT_NODE && label.nodeValue !== "Buy now") {
            label.nodeValue = "Buy now";
        }

        if (this.#mounted?.isConnected()) {
            return;
        }
        if (this.#mounted) {
            unmount(this.#mounted);
        }
        this.#mounted = mount(self_, {
            target: buyButton.parentElement!,
            anchor: buyButton.nextSibling ?? undefined,
            props: {
                onbid: () => this.#bid()
            }
        }) as self_;
    }

    #acceptTerms(): void {
        const form = this.#getForm();
        if (!form || this.#handledForms.has(form)) {
            return;
        }

        for (const checkbox of form.querySelectorAll<HTMLElement>("[role=checkbox]")) {
            // There's also a checkbox for saving the address
            if (checkbox.parentElement?.querySelector("a[href*='subscriber_agreement']")) {
                this.#handledForms.add(form); // only once, so it can be unchecked
                if (checkbox.getAttribute("aria-checked") !== "true") {
                    checkbox.click();
                }
                return;
            }
        }
    }

    // The page comes with the order book of the item it was opened on
    async #getPageOrderBook(marketHash: string): Promise<IOrderBookData|null> {
        try {
            const queryData: TReactQueryData = JSON.parse(await SteamFacade.global("SSR.renderContext.queryData"));
            const query = queryData.queries.find(({queryKey}) =>
                queryKey[0] === "market"
                && queryKey[1] === "orderbook"
                && queryKey[2] === this.context.appid
                && queryKey[3] === marketHash
            );
            const data = query?.state.data;
            return Number.isFinite(data?.amtMaxBuyOrder) && data.eCurrency ? data : null;
        } catch (e) {
            console.error(e);
            return null;
        }
    }

    async #fetchOrderBook(marketHash: string): Promise<IOrderBookData> {
        const url = new URL("https://steamcommunity.com/market/orderbook");
        url.searchParams.set("q", "Load");
        url.searchParams.set("qp", JSON.stringify([this.context.appid, marketHash]));

        const orderbook = parseOrderBookResponse(await RequestData.getJson(url));
        if (!orderbook) {
            throw new Error("Unsuccessful order book response");
        }
        return orderbook.data;
    }

    async #getBid(): Promise<Price> {
        const marketHash = decodeURIComponent(this.context.marketHash);
        // Moving to another item doesn't reload the page, only then the order book has to be requested
        const orderbook = await this.#getPageOrderBook(marketHash) ?? await this.#fetchOrderBook(marketHash);

        const currency = CurrencyManager.currencyIdToCode(orderbook.eCurrency);
        // Amounts are in hundredths, even for currencies that don't use decimals
        const step = CurrencyManager.getCurrencyInfo(currency).format.places === 0 ? 100 : 1;
        // Steam doesn't accept orders under $0.03, relevant when there are no other bids
        const bid = Math.max(Number(orderbook.amtMaxBuyOrder) + step, 3 * step);
        return new Price(bid / 100, currency);
    }

    async #bid(): Promise<void> {
        const marketHash = this.context.marketHash;
        let price: string;
        try {
            price = (await this.#getBid()).toString();
        } catch (e) {
            console.error(e);
            throw new Error("Couldn't load the current bids. Try again in a minute.");
        }

        if (marketHash !== this.context.marketHash) {
            return; // moved to a different item in the meantime
        }

        try {
            this.#getBuyButton()!.click();
            const input = await dynamicNode<HTMLInputElement>({
                selector: () => this.#getForm()?.querySelector<HTMLInputElement>("input[type=text]") ?? null,
                timeout: 5000
            });

            // Steam fills in the lowest listing when the window opens, make sure it doesn't replace the bid
            for (let attempt = 0; attempt < 3; ++attempt) {
                this.#setInputValue(input, price);
                await new Promise(resolve => setTimeout(resolve, 150));
                if (input.value === price) {
                    return;
                }
            }
            throw new Error("Price was replaced");
        } catch (e) {
            console.error(e);
            throw new Error(`Couldn't fill in the bid. Enter ${price} yourself.`);
        }
    }

    #setInputValue(input: HTMLInputElement, value: string): void {
        // React ignores changes made through its own overridden setter
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
        input.dispatchEvent(new Event("input", {bubbles: true}));
    }
}
