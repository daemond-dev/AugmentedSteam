import {mount, type ComponentProps} from "svelte";
import self_ from "./FGemCost.svelte";
import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
import FBuyColumnLine, {type Line} from "@Content/Features/Community/Market/FBuyColumnLine";
import {BidsChanged} from "@Content/Features/Community/Market/FBuyOrders";
import {EItemClass, isFoil, MarketPage} from "@Content/Features/Community/Market/CMarket";
import {isOld, ListAge} from "@Content/Modules/Market/age";
import GemCosts, {CardsPerBooster} from "@Content/Modules/Market/GemCosts";
import MarketBids, {type TMarketBid} from "@Content/Modules/Market/MarketBids";
import {formatPackPrice} from "@Content/Modules/Market/packPrice";
import {formatProfit, getHighRatio, getNextListing, getPackProfit, getReceived, getResaleProfit, hasKnownFees} from "@Content/Modules/Market/profit";
import SoldCounts, {isSellingLess, MinSales} from "@Content/Modules/Market/SoldCounts";

/** What people paid for a pack, when its lowest listing is far from that */
export interface UsualPrice {
    price: string,
    count: number, // sold in 30 days
    longCount: number, // sold in 90 days
    oldSalesAt: number|null, // when the sales were loaded, only when that was over a day ago
    isSellingLess: boolean, // than in the two months before
    profit: string|null, // from buying the lowest listing and selling it again, null when there's none
    next: string|null, // the listing that's left after that, when it's under the usual price
    listing: string|null, // the lowest one, when it's far enough under the usual price but the next one isn't known
    ratio: number|null // the lowest listing divided by the usual price, when it's far above
}

type Props = ComponentProps<typeof self_>;

export default class FGemCost extends FBuyColumnLine<Props> {

    #sack: TMarketBid|null = null; // the one the line with the gem cost is based on

    override async apply(): Promise<void> {
        await super.apply();
        window.addEventListener(BidsChanged, () => this.refresh()); // Steam's page loads the bids again every few seconds
    }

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
        this.#sack = null;
        const isBooster = this.context.itemClass === EItemClass.BoosterPack;
        const booster = await GemCosts.getBooster(parseInt(marketHash), marketHash);
        if (!booster || !isCurrent()) {
            return null;
        }

        const price = GemCosts.getPrice(isBooster ? booster.gems : booster.gems / CardsPerBooster);
        price.catch(e => console.error(e)); // the gems are still useful without it

        const profit = isBooster
            ? price.then(async () => this.#getProfit(marketHash, booster.gems, this.#sack = await GemCosts.getSack())).catch(() => null)
            : Promise.resolve(null);

        const usual = isBooster
            ? this.#getUsual(marketHash).catch(e => {
                console.error(e);
                return null;
            })
            : Promise.resolve(null);

        return {booster, isBooster, price, profit, usual};
    }

    protected override async reload(marketHash: string, props: Props|null): Promise<Props|null> {
        if (!props?.isBooster) {
            return null; // nothing about its bids
        }
        // Resolved first, or the lines would go away for a moment
        const usual = await this.#getUsual(marketHash);
        if (!this.#sack) { // it's still loading, and reads the bid after that
            return {...props, usual: Promise.resolve(usual)};
        }
        const profit = await this.#getProfit(marketHash, props.booster.gems, this.#sack);
        return {...props, usual: Promise.resolve(usual), profit: Promise.resolve(profit)};
    }

    /** The bid comes with the page, it's left out for items that were opened from another one */
    async #getBid(marketHash: string): Promise<TMarketBid|null> {
        if (this.context.item?.marketable === false) {
            return null; // Steam keeps the old bids
        }
        return await MarketBids.getLatest(753, marketHash, null);
    }

    /** The lowest listing against what people paid. Both come with the page, so this sends nothing. */
    async #getUsual(marketHash: string): Promise<UsualPrice|null> {
        const sales = await SoldCounts.getFromPage(753, marketHash);
        const bid = await this.#getBid(marketHash);
        if (!sales || !bid || bid.lowestListing <= 0 || bid.currency !== CurrencyManager.storeCurrency || !hasKnownFees(bid.currency)) {
            return null;
        }
        const {expected, count, longCount} = sales;
        // The copies that stay for sale sell first when they're cheaper
        const next = getNextListing(bid);
        const profit = expected === null || next === null ? 0 : getResaleProfit(bid.lowestListing, expected, next);
        const isCheap = expected !== null && next === null && getReceived(expected) > bid.lowestListing;
        const usual = sales.usual ?? sales.median;
        const ratio = longCount >= MinSales ? getHighRatio(bid.lowestListing, usual) : null;
        const shown = profit > 0 || isCheap ? expected : ratio === null ? null : usual;
        if (shown === null) {
            return null;
        }
        return {
            price: formatPackPrice(shown / 100, bid.currency),
            count,
            longCount,
            oldSalesAt: isOld(sales.loadedAt, Date.now(), ListAge) ? sales.loadedAt! : null,
            isSellingLess: isSellingLess(sales),
            profit: profit > 0 ? formatProfit(profit, bid.currency) : null,
            next: profit > 0 && next !== null && next < shown ? formatPackPrice(next / 100, bid.currency) : null,
            listing: isCheap ? formatPackPrice(bid.lowestListing / 100, bid.currency) : null,
            ratio
        };
    }

    async #getProfit(marketHash: string, gems: number, sack: TMarketBid): Promise<string|null> {
        const bid = await this.#getBid(marketHash);
        if (!bid) {
            return null;
        }
        const profit = getPackProfit(gems, bid, sack);
        return profit === null ? null : formatProfit(profit, bid.currency);
    }
}
