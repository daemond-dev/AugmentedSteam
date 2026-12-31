import self_ from "./FMarketBid.svelte";
import Feature from "@Content/Modules/Context/Feature";
import {mount, unmount} from "svelte";
import SelectorMap from "@Content/SelectorMap";
import dynamicNode from "@Content/Modules/DOM/DynamicNode";
import {getBidPrice, type BidType} from "@Content/Modules/Market/bidPrice";
import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
import Price from "@Content/Modules/Currency/Price";
import MarketBids from "@Content/Modules/Market/MarketBids";
import {RateLimitError} from "@Content/Modules/Market/SteamQueue";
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

        if (this.context.currentPage === MarketPage.Listing) {
            // Saves the bid, so the badge page can show it without a request
            MarketBids.getFromPage(this.context.appid, decodeURIComponent(this.context.marketHash));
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
                onbid: (type: BidType) => this.#bid(type)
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

    /** What to fill in for the price */
    async #getBid(type: BidType): Promise<string> {
        const appid = this.context.appid;
        const marketHash = decodeURIComponent(this.context.marketHash);
        // Only needs a request after moving to another item, that doesn't reload the page, or when the page has been open for a while
        const bid = await MarketBids.getForOrder(appid, marketHash);

        const amount = getBidPrice(bid, type);
        const {format} = CurrencyManager.getCurrencyInfo(bid.currency);
        if (format.places === 0 && amount % 100 !== 0) {
            // Shown without decimals elsewhere, but rounding it would bid less or more
            return (amount / 100).toFixed(2).replace(".", format.decimal);
        }
        return new Price(amount / 100, bid.currency).toString();
    }

    async #bid(type: BidType): Promise<void> {
        const marketHash = this.context.marketHash;
        let price: string;
        try {
            price = await this.#getBid(type);
        } catch (e) {
            console.error(e);
            throw e instanceof RateLimitError
                ? e
                : new Error("Couldn't load the current bids. Try again in a minute.");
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
