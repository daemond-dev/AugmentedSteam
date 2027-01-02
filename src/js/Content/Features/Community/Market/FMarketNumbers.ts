import {mount, type ComponentProps} from "svelte";
import self_ from "./FMarketNumbers.svelte";
import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
import Price from "@Content/Modules/Currency/Price";
import FBuyColumnLine, {type Line} from "@Content/Features/Community/Market/FBuyColumnLine";
import {BidsChanged, OrdersChanged} from "@Content/Features/Community/Market/FBuyOrders";
import {getDayVolume} from "@Content/Features/Community/Market/FSoldAmountLastDay";
import {EItemClass, isFoil, type default as CMarket, MarketPage} from "@Content/Features/Community/Market/CMarket";
import {getBidPrice} from "@Content/Modules/Market/bidPrice";
import {isOld, ListAge} from "@Content/Modules/Market/age";
import GemCosts, {CardsPerBooster, type TBoosterCost} from "@Content/Modules/Market/GemCosts";
import MarketBids, {type TMarketBid} from "@Content/Modules/Market/MarketBids";
import BuyOrders from "@Content/Modules/Market/BuyOrders";
import MarketPageData from "@Content/Modules/Market/MarketPageData";
import OwnAccounts from "@Content/Modules/Market/OwnAccounts";
import {formatPackPrice} from "@Content/Modules/Market/packPrice";
import {formatProfit, getHighRatio, getNextListing, getPackProfit, getReceived, getResaleProfit, hasKnownFees} from "@Content/Modules/Market/profit";
import SoldCounts, {isSellingLess, MinSales, type RecentSales} from "@Content/Modules/Market/SoldCounts";

/** A pack whose lowest listing is far from what people paid */
export interface UsualPrice {
    profit: string|null, // from buying the lowest listing and selling it again, null when there's none
    next: string|null, // the listing that's left after that, when it's under the usual price
    ratio: number|null // the lowest listing divided by the usual price, when it's far above
}

/** From crafting the pack and selling it */
export interface CraftProfit {
    profit: string,
    isListed: boolean // for what the flip sells for. Otherwise to the highest bid.
}

export interface GemCost {
    booster: TBoosterCost,
    price: Promise<Price|null>,
    crafts: CraftProfit[] // what the pack can be sold for, none for a card
}

export interface FlipNumbers {
    bid: string|null, // the highest one, the flip buys at it. Null when there are no bids.
    stepProfit: string|null, // with a bid one step higher. Null without a profit, or when the highest bid can be the user's own.
    isOwnBid: boolean,
    usual: string|null, // what people pay
    sell: string|null, // null when it isn't known what people pay
    listing: string|null, // the lowest one
    profit: string|null,
    count: number, // sold in 30 days
    longCount: number, // sold in 90 days
    isSellingLess: boolean, // than in the two months before
    isTooFew: boolean,
    perDay: number,
    oldSalesAt: number|null, // when the sales were loaded, only when that was over a day ago
    forSale: number|null, // these two are at any price
    wanted: number|null,
    own: {copies: number, loadedAt: number}|null // what the user had for sale
}

type Props = ComponentProps<typeof self_>["numbers"];

const Classes: string[] = [EItemClass.Card, EItemClass.Background, EItemClass.Emoticon, EItemClass.BoosterPack];
const SalesDays = 30;

/** Whether the page of this item gets everything about it in one place, below the buy button */
export function hasNumbers({currentPage, appid, itemClass}: CMarket): boolean {
    return currentPage === MarketPage.Listing && appid === 753 && itemClass !== null && Classes.includes(itemClass);
}

/** What can be earned with the item, and how it sells. Only the gem cost and the sales of the last day can take a request. */
export default class FMarketNumbers extends FBuyColumnLine<Props> {

    #sack: TMarketBid|null = null; // the one the gem cost is based on

    override async apply(): Promise<void> {
        await super.apply();
        // Steam's page loads the bids again every few seconds, and an order of the user can be the highest one
        window.addEventListener(BidsChanged, () => this.refresh());
        window.addEventListener(OrdersChanged, () => this.refresh());
    }

    protected override mountLine(target: HTMLElement, numbers: Props): Line {
        return mount(self_, {target, props: {numbers}}) as unknown as Line;
    }

    protected override isSupported(): boolean {
        return hasNumbers(this.context);
    }

    protected override async load(marketHash: string, isCurrent: () => boolean): Promise<Props|null> {
        this.#sack = null;
        this.#added = {};
        const numbers: Props = {...await this.#getFree(marketHash), isPack: this.#isPack(), volume: null, gems: null};

        getDayVolume(753, marketHash, this.context.user.storeCountry)
            .then(volume => this.#add({volume}, isCurrent))
            .catch(e => console.error(e));
        // Packs contain foil cards only by chance, there's no meaningful cost for one
        if (this.#isPack() || (this.context.itemClass === EItemClass.Card && !isFoil(this.context.item))) {
            this.#getGems(marketHash, isCurrent)
                .then(gems => this.#add({gems}, isCurrent))
                .catch(e => console.error(e));
        }
        return numbers;
    }

    protected override async reload(marketHash: string, numbers: Props|null): Promise<Props|null> {
        if (!numbers) {
            return null;
        }
        const {gems} = {...numbers, ...this.#added};
        const crafts = gems && this.#sack && this.#isPack() ? await this.#getCrafts(marketHash, gems.booster.gems, this.#sack) : gems?.crafts ?? [];
        return {...numbers, ...this.#added, ...await this.#getFree(marketHash), gems: gems && {...gems, crafts}};
    }

    #added: Partial<Props> = {}; // what was loaded after the rest was shown

    #add(numbers: Partial<Props>, isCurrent: () => boolean): void {
        if (isCurrent()) {
            this.#added = {...this.#added, ...numbers};
            this.refresh();
        }
    }

    #isPack(): boolean {
        return this.context.itemClass === EItemClass.BoosterPack;
    }

    /** What the page itself knows */
    async #getFree(marketHash: string): Promise<Pick<Props, "flip"|"usual">> {
        const flip = this.context.item?.marketable === false ? null : await this.#getFlip(marketHash); // Steam keeps the old bids
        const usual = this.#isPack() ? await this.#getUsual(marketHash) : null;
        return {flip, usual};
    }

    async #getGems(marketHash: string, isCurrent: () => boolean): Promise<GemCost|null> {
        const booster = await GemCosts.getBooster(parseInt(marketHash), marketHash);
        if (!booster || !isCurrent()) {
            return null;
        }
        const price = GemCosts.getPrice(this.#isPack() ? booster.gems : booster.gems / CardsPerBooster);
        price.then(async () => {
            if (this.#isPack() && isCurrent()) {
                this.#sack = await GemCosts.getSack();
                this.refresh(); // for the profit
            }
        }).catch(e => console.error(e)); // the gems are still useful without it
        return {booster, price, crafts: []};
    }

    async #getFlip(marketHash: string): Promise<FlipNumbers|null> {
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
        const isOwnBid = await this.#isOwnBid(marketHash, bid);
        // Without any bids there's nothing to say about what a seller takes. The list of booster packs buys at the highest bid too.
        const sell = this.#getSellPrice(bid, sales);
        const profit = sell === null || bid.amount <= 0 ? null : getReceived(sell) - bid.amount;
        const stepProfit = profit !== null && profit > 0 && !isOwnBid ? getReceived(sell!) - getBidPrice(bid, "above") : null;

        const own = isSignedIn ? (await OwnAccounts.getListings(steamId)).get(marketHash)?.find(listing => listing.steamId === steamId) : undefined;

        return {
            bid: bid.amount > 0 ? format(bid.amount) : null,
            stepProfit: stepProfit === null ? null : formatProfit(stepProfit, bid.currency),
            isOwnBid,
            usual: sales.expected === null ? null : format(sales.expected),
            sell: sell === null ? null : format(sell),
            listing: bid.lowestListing > 0 ? format(bid.lowestListing) : null,
            profit: profit === null ? null : formatProfit(profit, bid.currency),
            count: sales.count,
            longCount: sales.longCount,
            isSellingLess: isSellingLess(sales),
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
    async #isOwnBid(marketHash: string, {amount, currency}: TMarketBid): Promise<boolean> {
        const {steamId, isSignedIn} = this.context.user;
        if (!isSignedIn || amount <= 0) {
            return false;
        }
        const page = await MarketPageData.getItemBuyOrders();
        const latest = await BuyOrders.getLatest(steamId);
        const current = page?.appid === 753 && page.marketHash === marketHash ? page.orders.map(order => BuyOrders.parse(order)) : [];
        const saved = (await OwnAccounts.getOrders(steamId)).get(marketHash) ?? [];
        return [...current.filter(({id}) => !latest || latest.some(order => order.id === id)), ...saved]
            .some(order => order.price === amount && order.currency === currency);
    }

    /** A listing alone doesn't say what anyone pays. Without one, the next seller sets the price. */
    #getSellPrice({lowestListing}: TMarketBid, {expected}: RecentSales): number|null {
        return expected !== null && lowestListing > 0 ? Math.min(lowestListing, expected) : expected;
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
        const {expected, longCount} = sales;
        // The copies that stay for sale sell first when they're cheaper
        const next = getNextListing(bid);
        const profit = expected === null || next === null ? 0 : getResaleProfit(bid.lowestListing, expected, next);
        return {
            profit: profit > 0 ? formatProfit(profit, bid.currency) : null,
            next: profit > 0 && next !== null && expected !== null && next < expected ? formatPackPrice(next / 100, bid.currency) : null,
            ratio: longCount >= MinSales ? getHighRatio(bid.lowestListing, sales.usual ?? sales.median) : null
        };
    }

    /** A loss from the highest bid is left out when putting it up for sale pays more */
    async #getCrafts(marketHash: string, gems: number, sack: TMarketBid): Promise<CraftProfit[]> {
        const bid = await this.#getBid(marketHash);
        if (!bid) {
            return [];
        }
        const toBid = await this.#isOwnBid(marketHash, bid) ? null : getPackProfit(gems, bid, sack); // nobody sells to themselves
        const sales = await SoldCounts.getFromPage(753, marketHash);
        const sell = sales && this.#getSellPrice(bid, sales);
        const listed = sell ? getPackProfit(gems, {...bid, amount: sell}, sack) : null;
        const isMore = listed !== null && listed > (toBid ?? -Infinity);
        return [
            ...toBid !== null && (toBid > 0 || !isMore) ? [{profit: formatProfit(toBid, bid.currency), isListed: false}] : [],
            ...isMore ? [{profit: formatProfit(listed, bid.currency), isListed: true}] : []
        ];
    }
}
