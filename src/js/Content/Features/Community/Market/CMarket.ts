import ASEventHandler from "@Content/Modules/Events/ASEventHandler";
import Context, {type ContextParams} from "@Content/Modules/Context/Context";
import {bootstrapReact, features} from "@Content/bootstrap";
import commonFeatures from "@Content/Features/Common/_commonFeatures";
import FMarketStats from "@Content/Features/Community/Market/FMarketStats";
import FHighlightMarketItems from "@Content/Features/Community/Market/FHighlightMarketItems";
import FSoldAmountLastDay from "@Content/Features/Community/Market/FSoldAmountLastDay";
import RequestData from "@Content/Modules/Data/RequestData";
import FBadgePageLink from "@Content/Features/Community/Market/FBadgePageLink";
import FBackgroundPreviewLink from "@Content/Features/Community/Market/FBackgroundPreviewLink";
import FMarketBid from "@Content/Features/Community/Market/FMarketBid";
import FBuyOrders from "@Content/Features/Community/Market/FBuyOrders";
import FGemCost from "@Content/Features/Community/Market/FGemCost";
import FFoilGemValue from "@Content/Features/Community/Market/FFoilGemValue";
import FFlipLine from "@Content/Features/Community/Market/FFlipLine";
import FOrderCheck from "@Content/Features/Community/Market/FOrderCheck";
import FListingCheck from "@Content/Features/Community/Market/FListingCheck";
import FSellItem from "@Content/Features/Community/Market/FSellItem";
import FReceivedPrices from "@Content/Features/Community/Market/FReceivedPrices";
import MarketPageData from "@Content/Modules/Market/MarketPageData";
import SteamQueue from "@Content/Modules/Market/SteamQueue";

export const enum MarketPage {
    Home,
    Search,
    Listing,
    BuyOrders,
    SellListings,
    Other
}

export const enum EItemClass {
    Card = "item_class_2",
    Background = "item_class_3",
    Emoticon = "item_class_4",
    BoosterPack = "item_class_5"
}

// partial, derived from CEconItem_Description
export interface TCEconItem_Description {
    marketable?: boolean,
    appid: number,
    icon_url: string,
    icon_url_large: string,
    market_fee_app: number,
    market_hash_name: string,
    tags: Array<{
        category: string,
        internal_name: string
    }>,
    owner_actions?: Array<{link: string}>
}

export function isFoil(item: TCEconItem_Description|null): boolean {
    return item?.tags.some(tag => tag.internal_name === "cardborder_1") ?? false;
}

export default class CMarket extends Context {

    onPageNav: ASEventHandler<void> = new ASEventHandler<void>();
    onPageUpdate: ASEventHandler<void> = new ASEventHandler<void>();

    currentPage: MarketPage = MarketPage.Other;
    #currentUrl: string = "";

    #resolveReady: () => void = () => {};
    readonly #ready: Promise<void> = new Promise(resolve => this.#resolveReady = resolve);

    appid: number = 0;
    marketHash: string = "";
    item: TCEconItem_Description|null = null;
    readonly #descriptions: Map<string, Promise<TCEconItem_Description|null>> = new Map(); // of the items this page moved to
    itemClass: string|null = null;

    constructor(params: ContextParams) {
        super(params);

        this.#handlePageNav();

        const observer = new MutationObserver(() => {
            this.#handlePageNav();
            this.onPageUpdate.dispatch();
        });
        observer.observe(document.body, {
            childList: true,
            subtree: true
        });
    }

    /** Call once features are applied. A page event sent before that wouldn't reach them */
    setReady(): void {
        this.#resolveReady();
    }

    async #fetchItemDescription(appid: number, marketHash: string): Promise<TCEconItem_Description|null> {
        const name = decodeURIComponent(marketHash);
        const page = await MarketPageData.get<TCEconItem_Description>("description", appid, name);
        if (page?.data.tags) {
            return page.data;
        }
        if (appid !== 753) {
            return null; // everything that uses it is about Steam's own items
        }

        const key = `${appid}/${name}`;
        let description = this.#descriptions.get(key);
        if (!description) {
            description = SteamQueue.run(() => RequestData.getJson<{data: TCEconItem_Description}>(
                `https://steamcommunity.com/market/actions?q=QueryDescription&qp=${encodeURIComponent(JSON.stringify([appid, name]))}`
            )).then(response => response?.data ?? null);
            this.#descriptions.set(key, description);
            description.catch(() => this.#descriptions.delete(key)); // asked for again the next time
        }
        return description;
    }

    async #handlePageNav(): Promise<void> {
        if (this.#currentUrl === window.location.href) {
            return;
        }

        this.currentPage = MarketPage.Other;
        this.appid = 0;
        this.marketHash = "";
        this.item = null;
        this.itemClass = null;

        this.#currentUrl = window.location.href;
        const currentUrl = new URL(this.#currentUrl);

        let m;
        if (currentUrl.pathname.match(/\/market\/?$/)) {
            this.currentPage = MarketPage.Home;
        } else if (currentUrl.pathname.match(/\/search\/?$/)) {
            this.currentPage = MarketPage.Search;
        } else if (currentUrl.pathname.match(/\/market\/buyorders\/?$/)) {
            this.currentPage = MarketPage.BuyOrders;
        } else if (currentUrl.pathname.match(/\/market\/activelistings\/?$/)) {
            this.currentPage = MarketPage.SellListings;
        } else if ((m = currentUrl.pathname.match(/\/market\/listings\/(\d+)\/([^\/]+)/))) {
            this.currentPage = MarketPage.Listing;
            this.appid = Number(m[1]);
            this.marketHash = m[2]!;
            try {
                const item = await this.#fetchItemDescription(this.appid, this.marketHash);
                if (this.#currentUrl !== currentUrl.href) {
                    return; // moved to a different page in the meantime
                }
                this.item = item;
                for (const tag of this.item?.tags ?? []) {
                    if (tag.category === "item_class") {
                        this.itemClass = tag.internal_name ?? null;
                        break;
                    }
                }
            } catch (e) {
                console.error(e);
                if (this.#currentUrl !== currentUrl.href) {
                    return;
                }
                this.item = null;
                this.itemClass = null;
            }
        }

        await this.#ready;
        if (this.#currentUrl !== currentUrl.href) {
            return;
        }
        this.onPageNav.dispatch();

        console.log("Page", this.currentPage, this.#currentUrl);
    }
}

/**
 * @contentScript
 * @match *://steamcommunity.com/market
 * @match *://steamcommunity.com/market/*
 * @exclude *://steamcommunity.com/market/multibuy*
 */
export async function run(): Promise<void> {
    const params = await bootstrapReact();
    const context = new CMarket(params);

    await features(context, [
        ...commonFeatures(),
        FMarketStats,
        // FMarketLowestPrice,
        FHighlightMarketItems,
        FSoldAmountLastDay,
        FBadgePageLink,
        FBackgroundPreviewLink,
        FMarketBid,
        FBuyOrders,
        FGemCost,
        FFoilGemValue,
        FFlipLine,
        FOrderCheck,
        FListingCheck,
        FReceivedPrices,
        FSellItem
    ]);
    context.setReady();
}
