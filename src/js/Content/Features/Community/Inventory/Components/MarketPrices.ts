import SteamFacade from "@Content/Facades/SteamFacade";
import type {MarketInfo} from "@Content/Features/Community/Inventory/CInventory";
import Settings from "@Core/Storage/Settings.svelte";
import MarketBids, {ItemNotFoundError, type TMarketBid} from "@Content/Modules/Market/MarketBids";

interface IPriceResponse {
    low: number,
    high: number,
    lowFormatted: string
    highFormatted: string
}

interface IOrderBookData {
    amtMaxBuyOrder: number,
    amtMinSellOrder: number,
    eCurrency: number
}

interface IOrderBookPayload {
    success: boolean,
    data: IOrderBookData
}

type IOrderBookResponse = IOrderBookPayload | {data: IOrderBookPayload};

export function parseOrderBookResponse(response: IOrderBookResponse): IOrderBookPayload|null {
    // Steam currently wraps the orderbook payload in an outer `data` property.
    const orderbook = "success" in response ? response : response.data;
    return orderbook.success ? orderbook : null;
}

export default class MarketPrices {

    private readonly info: MarketInfo;
    private readonly _promise: Promise<IPriceResponse|null>;

    constructor(marketInfo: MarketInfo) {
        this.info = marketInfo;
        this._promise = this.fetchPrices();
    }

    private async fetchPrices(): Promise<IPriceResponse|null> {
        // A bid that was saved in the last few minutes does, on any page. A new one waits its turn in the queue and is saved for the others.
        let bid: TMarketBid;
        try {
            bid = await MarketBids.getForOrder(this.info.globalId, this.info.hashName);
        } catch (e) {
            if (e instanceof ItemNotFoundError) {
                return null;
            }
            throw e;
        }

        let priceLow = bid.amount;
        let priceHigh = bid.lowestListing;

        if (priceHigh > 0) {
            const diff = Settings.quickinv_diff;
            priceHigh = Math.max((priceHigh / 100) + Number(diff), 0);
            priceHigh = Number(priceHigh.toFixed(2)) * 100;
        }

        return await SteamFacade.getMarketPrices(
            priceLow,
            priceHigh,
            bid.currency,
            this.info.publisherFee
        );
    }

    get promise(): Promise<IPriceResponse|null> {
        return this._promise;
    }
}
