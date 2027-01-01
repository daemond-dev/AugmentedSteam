import SteamFacade from "@Content/Facades/SteamFacade";
import type {MarketInfo} from "@Content/Features/Community/Inventory/CInventory";
import Settings from "@Core/Storage/Settings.svelte";
import MarketBids, {ItemNotFoundError, OrderMaxAge, type TMarketBid} from "@Content/Modules/Market/MarketBids";
import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";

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

export type IOrderBookResponse = IOrderBookPayload | {data: IOrderBookPayload};

export function parseOrderBookResponse(response: IOrderBookResponse): IOrderBookPayload|null {
    // Steam currently wraps the orderbook payload in an outer `data` property.
    const orderbook = "success" in response ? response : response.data;
    return orderbook.success ? orderbook : null;
}

export default class MarketPrices {

    private readonly info: MarketInfo;
    private readonly _promise: Promise<IPriceResponse|null>;
    private readonly abort: AbortController = new AbortController();
    private isPending: boolean = true;

    /** How many item panels show these prices */
    public users: number = 0;

    private loadedAt: number|null = null;

    /** Too old to sell with. Counted from when they were here, the bid can have been a few minutes old by then. */
    get isOld(): boolean {
        return this.loadedAt !== null && this.loadedAt + OrderMaxAge <= Date.now();
    }

    constructor(marketInfo: MarketInfo) {
        this.info = marketInfo;
        this._promise = this.fetchPrices().finally(() => {
            this.isPending = false;
            this.loadedAt = Date.now();
        });
    }

    /**
     * For when another item was selected. A request that's still waiting for its turn isn't sent.
     * @returns Whether there was something left to cancel
     */
    cancel(): boolean {
        if (!this.isPending) {
            return false;
        }
        this.abort.abort();
        return true;
    }

    private async fetchPrices(): Promise<IPriceResponse|null> {
        const {globalId, hashName} = this.info;
        const {signal} = this.abort;

        // A bid that was saved in the last few minutes does, on any page. A new one waits its turn in the queue and is saved for the others.
        let bid: TMarketBid;
        try {
            // Saved bids aren't kept by account. The prices on the buttons are worked out with this page's wallet, so the currency has to be its own.
            const currency = CurrencyManager.currencyIdToCode(this.info.walletCurrency);
            bid = await MarketBids.getForOrder(globalId, hashName, {currency, signal});
            if (bid.currency !== currency) {
                return null;
            }
        } catch (e) {
            if (e instanceof ItemNotFoundError) {
                return null;
            }
            throw e;
        }

        let priceLow = bid.amount;
        let priceHigh = bid.lowestListing;

        if (priceHigh > 0) {
            // Steam's fee function compares amounts with ==, so a fraction of a cent gives another price
            priceHigh = Math.max(Math.round(priceHigh + Number(Settings.quickinv_diff) * 100), 1); // 0 means nobody sells it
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
