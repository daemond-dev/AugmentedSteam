import RequestData from "@Content/Modules/Data/RequestData";
import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
import SteamQueue from "@Content/Modules/Market/SteamQueue";

export const ResultsPerPage = 30;

export interface TMarketSearchAsset {
    asset_description: {
        market_name: string
    },
    eCurrency: number,
    strHash: string, // always in English
    strMinSellSubtotal: string
}

interface TMarketSearchResponse {
    data: {
        eResult: number,
        total_count: number,
        results: TMarketSearchAsset[]
    }
}

export interface TMarketSearch {
    appids: number[], // games the items belong to
    types: string[], // "item_class_2"
    language?: string
}

/** Community items for sale, with their lowest price */
export default class MarketSearch {

    private static getUrl({appids, types, language}: TMarketSearch, start: number): URL {
        const url = new URL("https://steamcommunity.com/market/actions");
        url.searchParams.set("q", "Search");
        url.searchParams.set("qp", JSON.stringify([{
            appid: 753,
            filters: {
                item_class: types,
                Game: appids.map(appid => `app_${appid}`)
            },
            price: {eCurrency: CurrencyManager.getCurrencyInfo(CurrencyManager.storeCurrency).id},
            accessoryFilters: {},
            sort: 4,
            direction: 2,
            start
        }]));
        if (language) {
            url.searchParams.set("l", language);
        }
        return url;
    }

    /** One request, up to 30 results */
    static async loadPage(search: TMarketSearch, start: number): Promise<{total: number, results: TMarketSearchAsset[]}> {
        const {data} = await SteamQueue.run(
            () => RequestData.getJson<TMarketSearchResponse>(this.getUrl(search, start))
        );
        if (data?.eResult !== 1) {
            throw new Error("Unsuccessful market search");
        }
        return {total: data.total_count, results: data.results};
    }
}
