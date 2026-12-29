import RequestData from "@Content/Modules/Data/RequestData";
import MarketPageData from "@Content/Modules/Market/MarketPageData";
import SteamQueue from "@Content/Modules/Market/SteamQueue";
import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
import LocalStorage from "@Core/Storage/LocalStorage";
import {parseOrderBookResponse} from "@Content/Features/Community/Inventory/Components/MarketPrices";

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
        const page = await MarketPageData.get<{amtMaxBuyOrder: number, eCurrency: number}>("orderbook", appid, marketHash);
        if (!page || !Number.isFinite(page.data.amtMaxBuyOrder) || !page.data.eCurrency) {
            return null;
        }

        const bid = {
            amount: page.data.amtMaxBuyOrder,
            currency: CurrencyManager.currencyIdToCode(page.data.eCurrency)
        };
        await this.save(appid, marketHash, bid, page.loadedAt);
        return bid;
    }

    /** Always current, use this for placing orders */
    static fetch(appid: number, marketHash: string): Promise<TMarketBid> {
        return SteamQueue.run(() => this.request(appid, marketHash));
    }

    /** Up to an hour old */
    static getSavedOrFetch(appid: number, marketHash: string): Promise<TMarketBid> {
        return SteamQueue.run(
            () => this.request(appid, marketHash),
            {getSaved: () => this.getSaved(appid, marketHash)}
        );
    }

    private static async request(appid: number, marketHash: string): Promise<TMarketBid> {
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
