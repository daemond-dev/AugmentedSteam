import self_ from "./FSoldAmountLastDay.svelte";
import Feature from "@Content/Modules/Context/Feature";
import SelectorMap from "@Content/SelectorMap";
import {hasNumbers} from "@Content/Features/Community/Market/FMarketNumbers";
import MarketPageData from "@Content/Modules/Market/MarketPageData";
import SoldCounts from "@Content/Modules/Market/SoldCounts";
import {mount, unmount} from "svelte";
import CMarket, {MarketPage} from "@Content/Features/Community/Market/CMarket";
import Settings from "@Core/Storage/Settings.svelte";

export default class FSoldAmountLastDay extends Feature<CMarket> {

    #mounted: self_|null = null;
    #item: string|null = null;

    override async isEnabled(): Promise<boolean> {
        return Settings.misc_community;
    }

    override async apply(): Promise<void> {
        this.context.onPageNav.subscribe(() => this.#onPageNav())
    }

    #unmount(): void {
        if (this.#mounted) {
            unmount(this.#mounted);
            this.#mounted = null;
            this.message("Unmounted");
        }
    }

    async #onPageNav(): Promise<void> {
        const target = document.querySelector<HTMLElement>(SelectorMap.market.listing.sellColumn);
        if (!target || this.context.currentPage !== MarketPage.Listing || hasNumbers(this.context)) {
            this.message("Non-listing page, or shown with the other numbers");
            this.#item = null;
            this.#unmount();
            return;
        }

        const {appid, marketHash} = this.context;
        const item = `${appid}/${marketHash}`;
        if (this.#item === item && (!this.#mounted || this.#mounted.isConnected())) {
            this.message("Already loading or mounted");
            return;
        }
        this.#item = item;

        let volume: number;
        try {
            volume = await getDayVolume(appid, decodeURIComponent(marketHash), this.context.user.storeCountry);
        } catch (e) {
            if (this.#item === item) {
                this.#item = null;
                this.#unmount();
            }
            throw e;
        }

        if (this.#item !== item) {
            return; // moved to a different item in the meantime
        }

        this.#unmount();
        this.#mounted = mount(self_, {target, props: {volume}}) as self_;
        this.message("Mounted");
    }
}

/** How many were sold in the last 24 hours. The page mostly knows, otherwise it takes a request. */
export async function getDayVolume(appid: number, marketHash: string, country: string): Promise<number> {
    return await getPageVolume(appid, marketHash) ?? await SoldCounts.getSavedOrFetch(appid, marketHash, country);
}

/** Sales of the last few weeks come with the page, by the hour */
async function getPageVolume(appid: number, marketHash: string): Promise<number|null> {
    const page = await MarketPageData.get<{
        prices?: Array<{time: number, purchases: number}>
    }>("pricehistory", appid, marketHash);
    if (!page?.data.prices) {
        return null;
    }

    const from = page.loadedAt / 1000 - 24 * 60 * 60;
    const volume = page.data.prices.reduce((sum, {time, purchases}) => time > from ? sum + purchases : sum, 0);
    await SoldCounts.save(appid, marketHash, volume, page.loadedAt).catch(e => console.error(e));
    return volume;
}
