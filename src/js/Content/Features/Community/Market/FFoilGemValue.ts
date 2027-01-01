import {mount, type ComponentProps} from "svelte";
import self_ from "./FFoilGemValue.svelte";
import FBuyColumnLine, {type Line} from "@Content/Features/Community/Market/FBuyColumnLine";
import {BidsChanged} from "@Content/Features/Community/Market/FBuyOrders";
import {EItemClass, isFoil, MarketPage} from "@Content/Features/Community/Market/CMarket";
import Price from "@Content/Modules/Currency/Price";
import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
import GemCosts from "@Content/Modules/Market/GemCosts";
import GemTypeValues, {type TGemType} from "@Content/Modules/Market/GemTypeValues";
import MarketBids, {type TMarketBid} from "@Content/Modules/Market/MarketBids";
import {getGemsCost} from "@Content/Modules/Market/profit";

type Props = ComponentProps<typeof self_>;

/** Foil cards turn into ten times the gems of a normal one, which can be worth more than the card */
export default class FFoilGemValue extends FBuyColumnLine<Props> {

    #sack: TMarketBid|null = null;

    override async apply(): Promise<void> {
        await super.apply();
        window.addEventListener(BidsChanged, () => this.refresh()); // Steam's page loads the bids again every few seconds
    }

    protected override mountLine(target: HTMLElement, props: Props): Line {
        return mount(self_, {target, props}) as unknown as Line;
    }

    /** Guessing the item type gives wrong values, so it only comes from the item's own link */
    #getType(): TGemType|null {
        for (const {link} of this.context.item?.owner_actions ?? []) {
            const m = link.match(/^javascript:GetGooValue\([^,]+,[^,]+,\s*(\d+),\s*(\d+),\s*(\d+)\s*\)/);
            if (m) {
                return {appid: Number(m[1]), itemType: Number(m[2]), border: Number(m[3])};
            }
        }
        return null;
    }

    protected override isSupported(): boolean {
        const {currentPage, appid, itemClass, item} = this.context;
        return currentPage === MarketPage.Listing
            && appid === 753
            && itemClass === EItemClass.Card
            && isFoil(item)
            && this.#getType() !== null;
    }

    protected override async load(marketHash: string, isCurrent: () => boolean): Promise<Props|null> {
        this.#sack = null;
        const gems = await GemTypeValues.get(this.#getType()!);
        if (!gems || !isCurrent()) {
            return null;
        }

        const money = GemCosts.getSack().then(sack => this.#getMoney(marketHash, gems, this.#sack = sack));
        money.catch(e => console.error(e)); // the gems are still useful without it
        return {gems, money};
    }

    protected override async reload(marketHash: string, props: Props|null): Promise<Props|null> {
        // While the sack is still loading there's nothing to change, the lowest listing is read after that
        return props && this.#sack
            ? {...props, money: Promise.resolve(await this.#getMoney(marketHash, props.gems, this.#sack))}
            : null;
    }

    async #getMoney(marketHash: string, gems: number, sack: TMarketBid): Promise<{value: string, gain: string|null}|null> {
        if (sack.lowestListing <= 0) {
            return null;
        }
        const {currency} = sack;
        const value = getGemsCost(gems, sack.lowestListing);

        // What a buyer pays already includes the fees
        const item = await MarketBids.getFromPage(753, marketHash) ?? await MarketBids.getSaved(753, marketHash);
        const gain = item && item.lowestListing > 0 && item.currency === currency ? value - item.lowestListing : 0;
        const smallest = CurrencyManager.getCurrencyInfo(currency).format.places === 0 ? 100 : 1;

        return {
            value: new Price(value / 100, currency).toString(),
            gain: gain >= smallest ? new Price(gain / 100, currency).toString() : null
        };
    }
}
