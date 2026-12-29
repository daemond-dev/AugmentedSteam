import {mount, type ComponentProps} from "svelte";
import self_ from "./FGemCost.svelte";
import FBuyColumnLine, {type Line} from "@Content/Features/Community/Market/FBuyColumnLine";
import {EItemClass, isFoil, MarketPage} from "@Content/Features/Community/Market/CMarket";
import GemCosts, {CardsPerBooster} from "@Content/Modules/Market/GemCosts";
import MarketBids from "@Content/Modules/Market/MarketBids";
import {formatProfit, getPackProfit} from "@Content/Modules/Market/profit";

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

        return {booster, isBooster, price, profit};
    }

    /** The bid comes with the page, it's left out for items that were opened from another one */
    async #getProfit(marketHash: string, gems: number): Promise<string|null> {
        if (this.context.item?.marketable === false) {
            return null; // Steam keeps the old bids
        }
        const bid = await MarketBids.getFromPage(753, marketHash) ?? await MarketBids.getSaved(753, marketHash);
        if (!bid) {
            return null;
        }
        const profit = getPackProfit(gems, bid, await GemCosts.getSack());
        return profit === null ? null : formatProfit(profit, bid.currency);
    }
}
