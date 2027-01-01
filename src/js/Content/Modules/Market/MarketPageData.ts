import SteamFacade from "@Content/Facades/SteamFacade";
import type {SteamBuyOrder} from "@Content/Modules/Market/BuyOrders";
import type {TMarketSearchAsset} from "@Content/Modules/Market/MarketSearch";
import type {TReactQueryData} from "@Content/Features/_types";

interface PageEntry<T> {
    data: T,
    loadedAt: number,
    isLive?: boolean // loaded by the page after it was opened
}

/**
 * Data that came with the market page. Only covers the item the page was opened on, not items opened from it.
 * The order books are the exception, those the page loads later are added.
 */
export default class MarketPageData {

    static #queries: Promise<TReactQueryData["queries"]>|null = null;
    static readonly #orderBooks: Map<string, PageEntry<any>> = new Map();

    static setOrderBook(appid: number, marketHash: string, data: unknown, loadedAt: number): void {
        this.#orderBooks.set(`${appid}/${marketHash}`, {data, loadedAt, isLive: true});
    }

    private static load(): Promise<TReactQueryData["queries"]> {
        return this.#queries ??= SteamFacade.global("SSR.renderContext.queryData")
            .then(data => (JSON.parse(data ?? "null") as TReactQueryData|null)?.queries ?? [])
            .catch(e => {
                console.error(e);
                return [];
            });
    }

    /**
     * Currency of the prices on this page, which is the wallet's when signed in.
     * Other places Steam gives a currency can follow the user's location instead.
     */
    static async getCurrency(): Promise<{id: number, isWallet: boolean}|null> {
        let isSignedIn = false;
        let id: number|undefined;
        try {
            for (const json of await SteamFacade.global<string[]|undefined>("SSR.loaderData") ?? []) {
                const data = JSON.parse(json);
                isSignedIn ||= Boolean(data?.steamid && data.steamid !== "0");
                id ??= data?.filterConfig?.currency?.eCurrency;
            }
        } catch (e) {
            console.error(e);
        }

        const orderbook = (await this.load()).find(({queryKey, state}) =>
            queryKey[0] === "market" && queryKey[1] === "orderbook" && state?.data?.eCurrency
        );
        id = orderbook?.state["data"].eCurrency ?? id;
        return id ? {id, isWallet: isSignedIn} : null;
    }

    /** When Steam made this page. The browser can show an older copy of it. */
    static async getLoadedAt(): Promise<number> {
        const times = (await this.load()).map(({state}) => Number(state?.["dataUpdatedAt"]) || 0);
        return Math.min(Math.max(0, ...times) || Date.now(), Date.now());
    }

    /** From Steam's own list of buy orders. Null on other pages, and when the list has more than one page. */
    static async getAllBuyOrders(): Promise<SteamBuyOrder[]|null> {
        for (const {queryKey, state} of await this.load()) {
            const data = state?.data;
            if (queryKey[0] === "buyorders" && queryKey[1]?.bCountOnly === false && data?.eResult === 1
                && Array.isArray(data.rgItems) && data.rgItems.length === data.cTotal) {
                return data.rgItems.map(({order}: {order: SteamBuyOrder}) => order);
            }
        }
        return null;
    }

    /** The first page of a longer list. Null when Steam's list isn't there. */
    static async getFirstBuyOrders(): Promise<{total: number, orders: SteamBuyOrder[], loadedAt: number}|null> {
        for (const {queryKey, state} of await this.load()) {
            const data = state?.data;
            if (queryKey[0] === "buyorders" && queryKey[1]?.bCountOnly === false && data?.eResult === 1 && Array.isArray(data.rgItems)) {
                return {
                    total: data.cTotal,
                    orders: data.rgItems.map(({order}: {order: SteamBuyOrder}) => order),
                    loadedAt: await this.getLoadedAt()
                };
            }
        }
        return null;
    }

    /** The items a search page came with */
    static async getSearchResults(): Promise<Array<{results: TMarketSearchAsset[], loadedAt: number}>> {
        return (await this.load()).flatMap(({queryKey, state}) => {
            const data = state?.data;
            const pages = Array.isArray(data?.pages) ? data.pages : [data]; // a list that grows has them in pages
            const results = queryKey[0] === "market" ? pages.flatMap((page: any) => Array.isArray(page?.results) ? page.results : []) : [];
            return results.length > 0 ? [{results, loadedAt: Number(state?.["dataUpdatedAt"]) || Date.now()}] : [];
        });
    }

    /** The user's orders for the item this page was opened on */
    static async getItemBuyOrders(): Promise<{appid: number, marketHash: string, orders: SteamBuyOrder[]}|null> {
        for (const json of await SteamFacade.global<string[]|undefined>("SSR.loaderData") ?? []) {
            const data = JSON.parse(json);
            const {appid, strItemName} = data?.listingQuery ?? {};
            if (appid && strItemName && Array.isArray(data.myOrders?.rgBuyOrders)) {
                return {appid, marketHash: strItemName, orders: data.myOrders.rgBuyOrders};
            }
        }
        return null;
    }

    static async get<T>(
        type: "description"|"orderbook"|"pricehistory",
        appid: number,
        marketHash: string
    ): Promise<PageEntry<T>|null> {
        const state = (await this.load()).find(({queryKey}) =>
            queryKey[0] === "market"
            && queryKey[1] === type
            && queryKey[2] === appid
            && queryKey[3] === marketHash
        )?.state;
        const live = type === "orderbook" ? this.#orderBooks.get(`${appid}/${marketHash}`) : undefined;
        return live && !(state?.data && state.dataUpdatedAt > live.loadedAt) ? live
            : state?.data ? {data: state.data, loadedAt: state.dataUpdatedAt} : null;
    }
}
