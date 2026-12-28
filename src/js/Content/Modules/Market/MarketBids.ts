import RequestData from "@Content/Modules/Data/RequestData";
import SteamFacade from "@Content/Facades/SteamFacade";
import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
import LocalStorage from "@Core/Storage/LocalStorage";
import {parseOrderBookResponse} from "@Content/Features/Community/Inventory/Components/MarketPrices";
import type {TReactQueryData} from "@Content/Features/_types";

export interface TMarketBid {
    amount: number, // in hundredths, even for currencies that don't use decimals; 0 when there are no bids
    currency: string
}

const MaxAge = 60 * 60 * 1000;

/** Highest buy orders of market items, saved for an hour to keep the number of requests down */
export default class MarketBids {

    private static getKey(appid: number, marketHash: string): string {
        return `${appid}/${marketHash}`;
    }

    static async getSaved(appid: number, marketHash: string): Promise<TMarketBid|null> {
        const saved = (await LocalStorage.get("market_bids"))?.[this.getKey(appid, marketHash)];
        return saved && saved.expiry > Date.now() ? saved.data : null;
    }

    private static async save(appid: number, marketHash: string, data: TMarketBid, loadedAt: number = Date.now()): Promise<void> {
        const now = Date.now();
        const bids = Object.fromEntries(
            Object.entries(await LocalStorage.get("market_bids") ?? {}).filter(([, {expiry}]) => expiry > now)
        );
        bids[this.getKey(appid, marketHash)] = {data, expiry: loadedAt + MaxAge};
        await LocalStorage.set("market_bids", bids);
    }

    /** A market page comes with the order book of the item it was opened on */
    static async getFromPage(appid: number, marketHash: string): Promise<TMarketBid|null> {
        try {
            const queryData: TReactQueryData = JSON.parse(await SteamFacade.global("SSR.renderContext.queryData"));
            const state = queryData.queries.find(({queryKey}) =>
                queryKey[0] === "market"
                && queryKey[1] === "orderbook"
                && queryKey[2] === appid
                && queryKey[3] === marketHash
            )?.state;
            if (!Number.isFinite(state?.data?.amtMaxBuyOrder) || !state!.data.eCurrency) {
                return null;
            }

            const bid = {
                amount: state!.data.amtMaxBuyOrder,
                currency: CurrencyManager.currencyIdToCode(state!.data.eCurrency)
            };
            await this.save(appid, marketHash, bid, state!.dataUpdatedAt);
            return bid;
        } catch (e) {
            console.error(e);
            return null;
        }
    }

    static async fetch(appid: number, marketHash: string): Promise<TMarketBid> {
        const url = new URL("https://steamcommunity.com/market/orderbook");
        url.searchParams.set("q", "Load");
        url.searchParams.set("qp", JSON.stringify([appid, marketHash]));

        const orderbook = parseOrderBookResponse(await RequestData.getJson(url));
        if (!orderbook) {
            throw new Error("Unsuccessful order book response");
        }

        const bid = {
            amount: Number(orderbook.data.amtMaxBuyOrder),
            currency: CurrencyManager.currencyIdToCode(orderbook.data.eCurrency)
        };
        await this.save(appid, marketHash, bid);
        return bid;
    }
}
