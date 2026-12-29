import self_ from "./FGemCost.svelte";
import Feature from "@Content/Modules/Context/Feature";
import {mount, unmount, type ComponentProps} from "svelte";
import dynamicNode from "@Content/Modules/DOM/DynamicNode";
import SelectorMap from "@Content/SelectorMap";
import GemCosts, {CardsPerBooster} from "@Content/Modules/Market/GemCosts";
import CMarket, {EItemClass, MarketPage} from "@Content/Features/Community/Market/CMarket";
import MarketBids from "@Content/Modules/Market/MarketBids";
import {formatProfit, getPackProfit} from "@Content/Modules/Market/profit";
import Settings from "@Core/Storage/Settings.svelte";

export default class FGemCost extends Feature<CMarket> {

    #mounted: self_|null = null;
    #item: string|null = null;
    #props: ComponentProps<typeof self_>|null = null;

    override async isEnabled(): Promise<boolean> {
        return Settings.misc_community;
    }

    override async apply(): Promise<void> {
        this.context.onPageNav.subscribe(() => this.#onPageNav());
        this.context.onPageUpdate.subscribe(() => this.#onPageUpdate(), true);
    }

    #getBuyColumn(): HTMLElement|null {
        return document.querySelector<HTMLElement>(SelectorMap.market.listing.buyColumn);
    }

    #reset(): void {
        this.#item = null;
        this.#props = null;
        if (this.#mounted) {
            unmount(this.#mounted);
            this.#mounted = null;
        }
    }

    #isSupported(): boolean {
        const {currentPage, appid, itemClass, item} = this.context;
        if (currentPage !== MarketPage.Listing || appid !== 753) {
            return false;
        }
        // Packs contain foil cards only by chance, there's no meaningful cost for one
        return itemClass === EItemClass.BoosterPack
            || (itemClass === EItemClass.Card && !item?.tags.some(tag => tag.internal_name === "cardborder_1"));
    }

    async #onPageNav(): Promise<void> {
        const {marketHash, itemClass} = this.context;
        const gameAppid = parseInt(marketHash);
        if (!this.#isSupported() || !gameAppid) {
            this.message("Not a card or booster pack");
            this.#reset();
            return;
        }

        if (this.#item === marketHash) {
            return; // already loading or loaded
        }
        this.#reset();
        this.#item = marketHash;

        try {
            // Don't send any requests if there's no place to show the result
            await dynamicNode({selector: () => this.#getBuyColumn(), timeout: 10000});
        } catch (e) {
            this.message("Buy column not found");
            return;
        }
        if (this.#item !== marketHash) {
            return;
        }

        const booster = await GemCosts.getBooster(gameAppid, decodeURIComponent(marketHash));
        if (this.#item !== marketHash || this.#props) {
            return; // moved to a different item in the meantime, or away and back
        }
        if (!booster) {
            this.message("Unknown set size");
            return;
        }

        const isBooster = itemClass === EItemClass.BoosterPack;
        const price = GemCosts.getPrice(isBooster ? booster.gems : booster.gems / CardsPerBooster);
        price.catch(e => console.error(e)); // the gems are still useful without it

        const profit = isBooster
            ? price.then(() => this.#getProfit(marketHash, booster.gems)).catch(() => null)
            : Promise.resolve(null);

        this.#props = {booster, isBooster, price, profit};
        this.#mount();
    }

    /** The bid comes with the page, it's left out for items that were opened from another one */
    async #getProfit(marketHash: string, gems: number): Promise<string|null> {
        const hash = decodeURIComponent(marketHash);
        const bid = await MarketBids.getFromPage(753, hash) ?? await MarketBids.getSaved(753, hash);
        if (!bid) {
            return null;
        }
        const profit = getPackProfit(gems, bid, await GemCosts.getSack());
        return profit === null ? null : formatProfit(profit, bid.currency);
    }

    /** The item is known before its description, which onPageNav waits for. React can also replace the column later. */
    #onPageUpdate(): void {
        if (this.#item !== null && this.#item !== this.context.marketHash) {
            this.#reset();
        }
        this.#mount();
    }

    #mount(): void {
        const target = this.#getBuyColumn();
        if (!this.#props || !target || this.#mounted?.isConnected()) {
            return;
        }
        if (this.#mounted) {
            unmount(this.#mounted);
        }
        this.#mounted = mount(self_, {target, props: this.#props}) as self_;
        this.message("Mounted");
    }
}
