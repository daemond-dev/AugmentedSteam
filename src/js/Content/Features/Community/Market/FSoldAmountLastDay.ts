import self_ from "./FSoldAmountLastDay.svelte";
import Feature from "@Content/Modules/Context/Feature";
import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
import RequestData from "@Content/Modules/Data/RequestData";
import SelectorMap from "@Content/SelectorMap";
import MarketPageData from "@Content/Modules/Market/MarketPageData";
import SteamQueue from "@Content/Modules/Market/SteamQueue";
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
        if (!target || this.context.currentPage !== MarketPage.Listing) {
            this.message("Non-listing page");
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
            volume = await this.#getPageVolume(appid, marketHash) ?? await this.#fetchVolume(appid, marketHash);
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

    /** Sales of the last few weeks come with the page, by the hour */
    async #getPageVolume(appid: number, marketHash: string): Promise<number|null> {
        const page = await MarketPageData.get<{
            prices?: Array<{time: number, purchases: number}>
        }>("pricehistory", appid, decodeURIComponent(marketHash));
        if (!page?.data.prices) {
            return null;
        }

        const from = page.loadedAt / 1000 - 24 * 60 * 60;
        return page.data.prices.reduce((sum, {time, purchases}) => time > from ? sum + purchases : sum, 0);
    }

    async #fetchVolume(appid: number, marketHash: string): Promise<number> {
        const country = this.context.user.storeCountry;
        const currencyNumber = CurrencyManager.getCurrencyInfo(CurrencyManager.storeCurrency).id;

        const data = await SteamQueue.run(() => RequestData.getJson<{
            success?: boolean,
            volume?: number
        }>(`https://steamcommunity.com/market/priceoverview/?appid=${appid}&country=${country}&currency=${currencyNumber}&market_hash_name=${marketHash}`));

        if (!data.success) {
            throw new Error("Failed to load data");
        }

        return data.volume ?? 0;
    }
}
