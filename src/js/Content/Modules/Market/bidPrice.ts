import Price from "@Content/Modules/Currency/Price";
import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
import type {TMarketBid} from "@Content/Modules/Market/MarketBids";
import WalletFees from "@Content/Modules/Market/WalletFees";

/** "lowest" is the same as the highest bid, "above" is one step over it */
export type BidType = "lowest"|"above";

/** Hash of the page to buy several items, FMultibuyBids fills in the bids when it's there */
export const BidHashes: Record<BidType, string> = {
    lowest: "#as-bid-lowest",
    above: "#as-bid-above"
};

/** In hundredths, even for currencies that don't use decimals */
export function getStep(currency: string): number {
    return CurrencyManager.getCurrencyInfo(currency).format.places === 0 ? 100 : 1;
}

/** In hundredths, like the bids themselves */
export function getBidPrice({amount, currency}: TMarketBid, type: BidType): number {
    const step = getStep(currency);
    if (amount <= 0) {
        return Math.max(3 * step, WalletFees.lowestPrice); // Steam doesn't accept orders under $0.03
    }
    return amount + (type === "above" ? step : 0);
}

/** "+$0.01" */
export function formatStep(currency: string = CurrencyManager.storeCurrency): string {
    return `+${new Price(getStep(currency) / 100, currency).toString()}`;
}
