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
