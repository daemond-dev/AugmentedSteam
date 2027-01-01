import {mount, type ComponentProps} from "svelte";
import self_ from "./FFlipLine.svelte";
import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
import Price from "@Content/Modules/Currency/Price";
import FBuyColumnLine, {type Line} from "@Content/Features/Community/Market/FBuyColumnLine";
import {BidsChanged, OrdersChanged} from "@Content/Features/Community/Market/FBuyOrders";
import {EItemClass, MarketPage} from "@Content/Features/Community/Market/CMarket";
import {getBidPrice} from "@Content/Modules/Market/bidPrice";
import {isOld, ListAge} from "@Content/Modules/Market/age";
import MarketBids, {type TMarketBid} from "@Content/Modules/Market/MarketBids";
import BuyOrders from "@Content/Modules/Market/BuyOrders";
import MarketPageData from "@Content/Modules/Market/MarketPageData";
import OwnAccounts from "@Content/Modules/Market/OwnAccounts";
import {formatPackPrice} from "@Content/Modules/Market/packPrice";
import {formatProfit, getReceived, hasKnownFees} from "@Content/Modules/Market/profit";
import SoldCounts, {MinSales} from "@Content/Modules/Market/SoldCounts";

type Props = ComponentProps<typeof self_>["line"];

const Classes: string[] = [EItemClass.Card, EItemClass.Background, EItemClass.Emoticon, EItemClass.BoosterPack];
const SalesDays = 30;

/** Whether buying at the highest bid and selling again leaves anything. Everything comes with the page, this sends nothing. */
export default class FFlipLine extends FBuyColumnLine<Props> {

    override async apply(): Promise<void> {
        await super.apply();
        // Steam's page loads the bids again every few seconds, and an order of the user can be the highest one
        window.addEventListener(BidsChanged, () => this.refresh());
        window.addEventListener(OrdersChanged, () => this.refresh());
    }

    protected override mountLine(target: HTMLElement, line: Props): Line {
        return mount(self_, {target, props: {line}}) as unknown as Line;
    }

    protected override isSupported(): boolean {
        const {currentPage, appid, itemClass, item} = this.context;
        return currentPage === MarketPage.Listing
            && appid === 753
            && itemClass !== null && Classes.includes(itemClass)
            && item?.marketable !== false; // Steam keeps the old bids
    }

    protected override async load(marketHash: string): Promise<Props|null> {
        const bid = await MarketBids.getLatest(753, marketHash, CurrencyManager.storeCurrency);
        const sales = await SoldCounts.getFromPage(753, marketHash);
        if (!bid || !sales || !hasKnownFees(bid.currency)) {
            return null;
        }

        const isPack = this.context.itemClass === EItemClass.BoosterPack;
        const format = (amount: number) => isPack
            ? formatPackPrice(amount / 100, bid.currency)
            : new Price(amount / 100, bid.currency).toString();

        const {steamId, isSignedIn} = this.context.user;
        const isOwnBid = isSignedIn && bid.amount > 0 && await this.#isOwnBid(steamId, marketHash, bid);
        // Without any bids there's nothing to say about what a seller takes. Over an own bid, a step only costs more.
        const buy = bid.amount > 0 ? getBidPrice(bid, isOwnBid ? "lowest" : "above") : null;
        // A listing alone doesn't say what anyone pays. Without one, the next seller sets the price.
        const sell = sales.expected === null ? null : bid.lowestListing > 0 ? Math.min(bid.lowestListing, sales.expected) : sales.expected;
        const profit = sell === null || buy === null ? null : getReceived(sell) - buy;

        const own = isSignedIn ? (await OwnAccounts.getListings(steamId)).get(marketHash)?.find(listing => listing.steamId === steamId) : undefined;

        return {
            buy: buy === null ? null : format(buy),
            bid: bid.amount > 0 ? format(bid.amount) : null,
            isOwnBid,
            usual: sales.expected === null ? null : format(sales.expected),
            sell: sell === null ? null : format(sell),
            listing: bid.lowestListing > 0 ? format(bid.lowestListing) : null,
            profit: profit === null ? null : {text: profit < 0 ? format(-profit) : formatProfit(profit, bid.currency), isPositive: profit > 0, isZero: profit === 0},
            count: sales.count,
            longCount: sales.longCount,
            isTooFew: sales.longCount < MinSales,
            perDay: sales.count / SalesDays,
            oldSalesAt: isOld(sales.loadedAt, Date.now(), ListAge) ? sales.loadedAt! : null,
            forSale: bid.forSale ?? null,
            wanted: bid.wanted ?? null,
            own: own && own.copies > 0 ? {copies: own.copies, loadedAt: own.loadedAt} : null
        };
    }

    /**
     * Whether the highest bid can be an order of the user, on this account or another one.
     * The saved list of this account has what the page came with, and what changed on it since. Without one there's only the page.
     */
    async #isOwnBid(steamId: string, marketHash: string, {amount, currency}: TMarketBid): Promise<boolean> {
        const page = await MarketPageData.getItemBuyOrders();
        const latest = await BuyOrders.getLatest(steamId);
        const current = page?.appid === 753 && page.marketHash === marketHash ? page.orders.map(order => BuyOrders.parse(order)) : [];
        const saved = (await OwnAccounts.getOrders(steamId)).get(marketHash) ?? [];
        return [...current.filter(({id}) => !latest || latest.some(order => order.id === id)), ...saved]
            .some(order => order.price === amount && order.currency === currency);
    }
}
