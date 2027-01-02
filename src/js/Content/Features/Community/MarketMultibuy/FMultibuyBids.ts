import type CMarketMultibuy from "@Content/Features/Community/MarketMultibuy/CMarketMultibuy";
import Feature from "@Content/Modules/Context/Feature";
import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
import Price from "@Content/Modules/Currency/Price";
import DOMHelper from "@Content/Modules/DOM/DOMHelper";
import {BidHashes, getBidPrice, type BidChoice, type BidType} from "@Content/Modules/Market/bidPrice";
import getSmartBid, {formatSmartBid} from "@Content/Modules/Market/smartBid";
import {getSalesRates} from "@Content/Modules/Market/marketSpeed";
import {formatAge, isOld} from "@Content/Modules/Market/age";
import BuyOrders from "@Content/Modules/Market/BuyOrders";
import MarketBids from "@Content/Modules/Market/MarketBids";
import "./FMultibuyBids.css";

/** Turns Steam's page to buy several items into one to bid on them, with the bids the badge page loaded */
export default class FMultibuyBids extends Feature<CMarketMultibuy> {

    override async isEnabled(): Promise<boolean> {
        return this.#getType() !== null;
    }

    #getType(): BidChoice|null {
        const types: BidChoice[] = ["smart", "lowest", "above"];
        return types.find(type => BidHashes[type] === window.location.hash) ?? null;
    }

    override async apply(): Promise<void> {
        const type = this.#getType()!;
        const params = new URLSearchParams(window.location.search);
        const appid = Number(params.get("appid"));
        const [bids, getRate] = await Promise.all([MarketBids.getAllKept(appid), getSalesRates(appid)]);

        const now = Date.now();
        const prices: Record<string, {price: number, note: string}> = {};
        let oldest = now;
        // The older ones are left out below, an order needs a current price
        for (const hash of params.getAll("items[]")) {
            const bid = bids[hash];
            if (!bid || bid.currency !== CurrencyManager.storeCurrency || isOld(bid.loadedAt, now)) {
                continue;
            }
            const smart = type === "smart" ? getSmartBid(bid, getRate(hash)) : null;
            prices[hash] = {
                price: smart?.price ?? getBidPrice(bid, type as BidType),
                note: smart && (smart.type === "above" || smart.buysNow)
                    ? formatSmartBid(smart, new Price(bid.amount / 100, bid.currency).toString(), bid.currency)
                    : ""
            };
            oldest = Math.min(oldest, bid.loadedAt);
        }
        DOMHelper.insertScript("scriptlets/Community/Market/multibuyBids.js", {
            prices, type, age: formatAge(oldest, now), placed: await this.#getPlaced()
        });
    }

    /** A reload fills in the quantities again, also of cards that were just bought. The time stays with this visit, the button on the badge page starts a new one. */
    async #getPlaced(): Promise<string[]> {
        const openedAt: number = history.state?.asOpenedAt ?? performance.timeOrigin;
        history.replaceState({...history.state, asOpenedAt: openedAt}, "");
        const {user} = this.context;
        return user.isSignedIn ? BuyOrders.getPlacedSince(user.steamId, openedAt) : [];
    }
}
