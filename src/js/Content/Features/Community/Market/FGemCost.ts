import {mount, type ComponentProps} from "svelte";
import self_ from "./FGemCost.svelte";
import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
import FBuyColumnLine, {type Line} from "@Content/Features/Community/Market/FBuyColumnLine";
import {EItemClass, isFoil, MarketPage} from "@Content/Features/Community/Market/CMarket";
import GemCosts, {CardsPerBooster} from "@Content/Modules/Market/GemCosts";
import MarketBids, {type TMarketBid} from "@Content/Modules/Market/MarketBids";
import {formatPackPrice} from "@Content/Modules/Market/packPrice";
import {formatProfit, getHighRatio, getPackProfit, getReceived, hasKnownFees} from "@Content/Modules/Market/profit";
import SoldCounts, {isSellingLess} from "@Content/Modules/Market/SoldCounts";

/** What people paid for a pack, when its lowest listing is far from that */
export interface UsualPrice {
    price: string,
    count: number, // sold in 30 days
    longCount: number, // sold in 90 days
    isSellingLess: boolean, // than in the two months before
    profit: string|null, // from buying the lowest listing and selling it at the usual price, null when there's none
    ratio: number|null // the lowest listing divided by the usual price, when it's far above
}

type Props = ComponentProps<typeof self_>;

export default class FGemCost extends FBuyColumnLine<Props> {

    protected override mountLine(target: HTMLElement, props: Props): Line {
        return mount(self_, {target, props}) as unknown as Line;
    }

    protected override isSupported(): boolean {
        const {currentPage, appid, marketHash, itemClass, item} = this.context;
        if (currentPage !== MarketPage.Listing || appid !== 753 || !parseInt(marketHash)) {
            return false;
        }
        // Packs contain foil cards only by chance, there's no meaningful cost for one
        return itemClass === EItemClass.BoosterPack || (itemClass === EItemClass.Card && !isFoil(item));
    }

    protected override async load(marketHash: string, isCurrent: () => boolean): Promise<Props|null> {
        const isBooster = this.context.itemClass === EItemClass.BoosterPack;
        const booster = await GemCosts.getBooster(parseInt(marketHash), marketHash);
        if (!booster || !isCurrent()) {
            return null;
        }

        const price = GemCosts.getPrice(isBooster ? booster.gems : booster.gems / CardsPerBooster);
        price.catch(e => console.error(e)); // the gems are still useful without it

        const profit = isBooster
            ? price.then(() => this.#getProfit(marketHash, booster.gems)).catch(() => null)
            : Promise.resolve(null);

        const usual = isBooster
            ? this.#getUsual(marketHash).catch(e => {
                console.error(e);
                return null;
            })
            : Promise.resolve(null);

        return {booster, isBooster, price, profit, usual};
    }

    /** The bid comes with the page, it's left out for items that were opened from another one */
    async #getBid(marketHash: string): Promise<TMarketBid|null> {
        if (this.context.item?.marketable === false) {
            return null; // Steam keeps the old bids
        }
        return await MarketBids.getFromPage(753, marketHash) ?? await MarketBids.getSaved(753, marketHash);
    }

    /** The lowest listing against what people paid. Both come with the page, so this sends nothing. */
    async #getUsual(marketHash: string): Promise<UsualPrice|null> {
        const sales = await SoldCounts.getFromPage(753, marketHash);
        const bid = await this.#getBid(marketHash);
        if (!sales || !bid || bid.lowestListing <= 0 || bid.currency !== CurrencyManager.storeCurrency || !hasKnownFees(bid.currency)) {
            return null;
        }
        const {expected, count, longCount} = sales;
        const profit = expected === null ? 0 : getReceived(expected) - bid.lowestListing;
        const usual = sales.usual ?? sales.median;
        const ratio = getHighRatio(bid.lowestListing, usual);
        const shown = profit > 0 ? expected : ratio === null ? null : usual;
        if (shown === null) {
            return null;
        }
        return {
            price: formatPackPrice(shown / 100, bid.currency),
            count,
            longCount,
            isSellingLess: isSellingLess(sales),
            profit: profit > 0 ? formatProfit(profit, bid.currency) : null,
            ratio
        };
    }

    async #getProfit(marketHash: string, gems: number): Promise<string|null> {
        const bid = await this.#getBid(marketHash);
        if (!bid) {
            return null;
        }
        const profit = getPackProfit(gems, bid, await GemCosts.getSack());
        return profit === null ? null : formatProfit(profit, bid.currency);
    }
}
