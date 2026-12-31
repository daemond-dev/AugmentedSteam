import {mount, type ComponentProps} from "svelte";
import self_ from "./FFlipLine.svelte";
import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
import Price from "@Content/Modules/Currency/Price";
import FBuyColumnLine, {type Line} from "@Content/Features/Community/Market/FBuyColumnLine";
import {EItemClass, MarketPage} from "@Content/Features/Community/Market/CMarket";
import {getBidPrice} from "@Content/Modules/Market/bidPrice";
import MarketBids from "@Content/Modules/Market/MarketBids";
import OwnAccounts from "@Content/Modules/Market/OwnAccounts";
import {formatPackPrice} from "@Content/Modules/Market/packPrice";
import {formatProfit, getReceived, hasKnownFees} from "@Content/Modules/Market/profit";
import SoldCounts from "@Content/Modules/Market/SoldCounts";

type Props = ComponentProps<typeof self_>;

const Classes: string[] = [EItemClass.Card, EItemClass.Background, EItemClass.Emoticon, EItemClass.BoosterPack];
const SalesDays = 30;

/** Whether buying at the highest bid and selling again leaves anything. Everything comes with the page, this sends nothing. */
export default class FFlipLine extends FBuyColumnLine<Props> {

    protected override mountLine(target: HTMLElement, props: Props): Line {
        return mount(self_, {target, props}) as unknown as Line;
    }

    protected override isSupported(): boolean {
        const {currentPage, appid, itemClass, item} = this.context;
        return currentPage === MarketPage.Listing
            && appid === 753
            && itemClass !== null && Classes.includes(itemClass)
            && item?.marketable !== false; // Steam keeps the old bids
    }

    protected override async load(marketHash: string): Promise<Props|null> {
        const bid = await MarketBids.getFromPage(753, marketHash) ?? await MarketBids.getSaved(753, marketHash);
        const sales = await SoldCounts.getFromPage(753, marketHash);
        if (!bid || !sales || bid.currency !== CurrencyManager.storeCurrency || !hasKnownFees(bid.currency)) {
            return null;
        }

        const isPack = this.context.itemClass === EItemClass.BoosterPack;
        const format = (amount: number) => isPack
            ? formatPackPrice(amount / 100, bid.currency)
            : new Price(amount / 100, bid.currency).toString();

        const buy = getBidPrice(bid, "above");
        // A listing alone doesn't say what anyone pays. Without one, the next seller sets the price.
        const sell = sales.expected === null ? null : bid.lowestListing > 0 ? Math.min(bid.lowestListing, sales.expected) : sales.expected;
        const profit = sell === null ? null : getReceived(sell) - buy;
        const spread = sell === null && bid.lowestListing > 0 ? getReceived(bid.lowestListing) - buy : null;

        const {steamId, isSignedIn} = this.context.user;
        const own = isSignedIn ? (await OwnAccounts.getListings(steamId)).get(marketHash)?.find(listing => listing.steamId === steamId) : undefined;

        return {
            buy: format(buy),
            sell: sell === null ? null : format(sell),
            listing: bid.lowestListing > 0 ? format(bid.lowestListing) : null,
            profit: profit === null ? null : {text: formatProfit(profit, bid.currency), isPositive: profit > 0},
            spread: spread === null ? null : formatProfit(spread, bid.currency),
            count: sales.count,
            longCount: sales.longCount,
            perDay: sales.count / SalesDays,
            forSale: bid.forSale ?? null,
            wanted: bid.wanted ?? null,
            own: own && own.copies > 0 ? {copies: own.copies, loadedAt: own.loadedAt} : null
        };
    }
}
