import Context, {type ContextParams} from "@Content/Modules/Context/Context";
import {bootstrapLegacy, features} from "@Content/bootstrap";
import commonFeatures from "@Content/Features/Common/_commonFeatures";
import FBuyOrders from "@Content/Features/Community/Market/FBuyOrders";
import FMultibuyBids from "@Content/Features/Community/MarketMultibuy/FMultibuyBids";

/** Steam's page to buy several items at once, it's still made like the older pages */
export default class CMarketMultibuy extends Context {

    constructor(params: ContextParams) {
        super(params);
    }
}

/**
 * @contentScript
 * @match *://steamcommunity.com/market/multibuy*
 */
export async function run(): Promise<void> {
    const params = await bootstrapLegacy();
    const context = new CMarketMultibuy(params);

    await features(context, [
        ...commonFeatures(),
        FBuyOrders,
        FMultibuyBids
    ]);
}
