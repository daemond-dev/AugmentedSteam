import CardSets from "@Content/Modules/Market/CardSets";
import MarketBids, {type TMarketBid} from "@Content/Modules/Market/MarketBids";
import {SackHash} from "@Content/Modules/Market/sackHash";
import {RateLimitError} from "@Content/Modules/Market/SteamQueue";
import LocalStorage from "@Core/Storage/LocalStorage";
import Price from "@Content/Modules/Currency/Price";

export const GemsPerSet = 6000;
const GemsPerSack = 1000;
const RetryDelay = 30 * 60 * 1000;
export {SackHash};

export const CardsPerBooster = 3;

export interface TBoosterCost {
    gems: number,
    setSize: number,
    isCertain: boolean
}

export default class GemCosts {

    /** Steam charges 6000 gems divided by the number of cards in the set, 1200 for 5 cards and 400 for 15 */
    static async getBooster(appid: number, marketHash: string): Promise<TBoosterCost|null> {
        const set = await CardSets.get(appid, marketHash);
        return set?.size
            ? {gems: Math.round(GemsPerSet / set.size), setSize: set.size, isCertain: set.isCertain}
            : null;
    }

    /** What the gems cost when bought in sacks, at the lowest price one is for sale */
    static async getPrice(gems: number): Promise<Price|null> {
        const sack = await this.getSack();
        return sack.lowestListing > 0
            ? new Price(Math.round(sack.lowestListing * gems / GemsPerSack) / 100, sack.currency) // rounded like getGemsCost
            : null;
    }

    static async getSack(): Promise<TMarketBid> {
        const saved = await MarketBids.getSavedSack();
        if (saved) {
            return saved;
        }

        let isWaiting = false;
        try {
            return await MarketBids.getSavedOrFetch(753, SackHash, async () => {
                if ((await LocalStorage.get("gem_price_retry") ?? 0) > Date.now()) {
                    isWaiting = true;
                    throw new Error("The last request for the gem price failed, waiting before the next one");
                }
            }, {currency: null});
        } catch (e) {
            // Without a connection (TypeError) Steam wasn't asked
            if (!isWaiting && !(e instanceof RateLimitError) && !(e instanceof TypeError)) {
                await LocalStorage.set("gem_price_retry", Date.now() + RetryDelay);
            }
            throw e;
        }
    }
}
