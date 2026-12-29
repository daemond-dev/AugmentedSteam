import SteamFacade from "@Content/Facades/SteamFacade";
import type {TReactQueryData} from "@Content/Features/_types";

/** Data that came with the market page. Only covers the item the page was opened on, not items opened from it */
export default class MarketPageData {

    static #queries: Promise<TReactQueryData["queries"]>|null = null;

    private static load(): Promise<TReactQueryData["queries"]> {
        return this.#queries ??= SteamFacade.global("SSR.renderContext.queryData")
            .then(data => (JSON.parse(data) as TReactQueryData).queries)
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

    static async get<T>(
        type: "description"|"orderbook"|"pricehistory",
        appid: number,
        marketHash: string
    ): Promise<{data: T, loadedAt: number}|null> {
        const state = (await this.load()).find(({queryKey}) =>
            queryKey[0] === "market"
            && queryKey[1] === type
            && queryKey[2] === appid
            && queryKey[3] === marketHash
        )?.state;
        return state?.data ? {data: state.data, loadedAt: state.dataUpdatedAt} : null;
    }
}
