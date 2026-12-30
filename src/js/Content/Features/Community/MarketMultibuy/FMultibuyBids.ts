import type CMarketMultibuy from "@Content/Features/Community/MarketMultibuy/CMarketMultibuy";
import Feature from "@Content/Modules/Context/Feature";
import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
import DOMHelper from "@Content/Modules/DOM/DOMHelper";
import {BidHashes, getBidPrice, type BidType} from "@Content/Modules/Market/bidPrice";
import MarketBids from "@Content/Modules/Market/MarketBids";
import "./FMultibuyBids.css";

/** Turns Steam's page to buy several items into one to bid on them, with the bids the badge page loaded */
export default class FMultibuyBids extends Feature<CMarketMultibuy> {

    override async isEnabled(): Promise<boolean> {
        return this.#getType() !== null;
    }

    #getType(): BidType|null {
        const types: BidType[] = ["lowest", "above"];
        return types.find(type => BidHashes[type] === window.location.hash) ?? null;
    }

    override async apply(): Promise<void> {
        const type = this.#getType()!;
        const appid = Number(new URLSearchParams(window.location.search).get("appid"));
        const prices = Object.fromEntries(
            Object.entries(await MarketBids.getAllSaved(appid))
                .filter(([, {currency}]) => currency === CurrencyManager.storeCurrency)
                .map(([hash, bid]) => [hash, getBidPrice(bid, type)])
        );
        DOMHelper.insertScript("scriptlets/Community/Market/multibuyBids.js", {prices, type});
    }
}
