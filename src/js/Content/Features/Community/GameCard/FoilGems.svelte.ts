import type CardBids from "@Content/Features/Community/GameCard/CardBids.svelte";
import type {CardBid} from "@Content/Features/Community/GameCard/CardBids.svelte";
import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
import Price from "@Content/Modules/Currency/Price";
import {SackHash} from "@Content/Modules/Market/GemCosts";
import GemItems from "@Content/Modules/Market/GemItems";
import GemTypeValues, {isFoilHash} from "@Content/Modules/Market/GemTypeValues";
import {getLoadError} from "@Content/Modules/Market/loadError";
import MarketBids, {type TMarketBid} from "@Content/Modules/Market/MarketBids";
import type {TMarketSearchAsset} from "@Content/Modules/Market/MarketSearch";
import {getGemsCost} from "@Content/Modules/Market/profit";
import {BulkDelay} from "@Content/Modules/Market/SteamQueue";

export interface FoilListing {
    marketHash: string,
    price: number, // in hundredths
    forSale: number|null,
    card: CardBid // has newer ones when something was loaded since
}

/** The foil cards of one game against the gems they turn into. All of them give the same number of gems. */
export default class FoilGems {

    listings: FoilListing[] = $state.raw([]);
    gems: number|null = $state(null);
    sack: TMarketBid|null = $state.raw(null);
    requests: number = $state(0); // what's left to load
    isLoading: boolean = $state(false);
    error: string|null = $state(null);

    readonly #appid: number;
    readonly #bids: CardBids;

    /** @param sack Loaded for the cost of a booster pack */
    constructor(appid: number, assets: Promise<TMarketSearchAsset[]|null>, bids: CardBids, sack: Promise<TMarketBid|null>) {
        this.#appid = appid;
        this.#bids = bids;
        this.#start(assets, sack).catch(e => console.error(e));
    }

    async #start(assets: Promise<TMarketSearchAsset[]|null>, sack: Promise<TMarketBid|null>): Promise<void> {
        const list = await assets;
        await sack; // it's saved then
        await this.update(list ?? []);
    }

    /** Sends nothing */
    async update(assets: TMarketSearchAsset[]): Promise<void> {
        const currency = CurrencyManager.storeCurrency;
        const listings = assets
            .filter(({strHash, eCurrency}) => isFoilHash(strHash) && CurrencyManager.currencyIdToCode(eCurrency) === currency)
            .map(({strHash, strMinSellSubtotal, cSellOrders}): FoilListing => ({
                marketHash: strHash,
                price: Math.round((Price.parseFromString(strMinSellSubtotal, currency)?.value ?? 0) * 100),
                forSale: cSellOrders ?? null,
                card: this.#bids.add(strHash, null)
            }))
            .filter(({price}) => price > 0);
        await this.#refresh(listings);
        this.listings = listings;
    }

    async #refresh([listing]: FoilListing[]): Promise<void> {
        const [foils, sack, types, items] = await Promise.all([
            GemTypeValues.getFoils(),
            MarketBids.getSavedSack(),
            GemItems.getTypes(),
            GemItems.getGems()
        ]);
        // 0 is saved for a card that can't be turned into gems, asking again gives nothing
        this.gems = foils.get(this.#appid) ?? (items[listing?.marketHash ?? ""] === 0 ? 0 : null);
        this.sack = sack?.currency === CurrencyManager.storeCurrency ? sack : null;
        // The item type is on the order page. Guessing it gives wrong values.
        this.requests = (this.gems === null ? types[listing?.marketHash ?? ""] ? 1 : 2 : 0) + (this.sack ? 0 : 1);
    }

    /** Only when asked for. The gem value is saved for good, the price of a sack for an hour. */
    async load(): Promise<void> {
        const [listing] = this.listings;
        if (!listing || this.isLoading) {
            return;
        }
        this.isLoading = true;
        this.error = null;
        try {
            if (this.gems === null) {
                const failed: string[] = [];
                await GemItems.loadGems([listing.marketHash], {delay: BulkDelay}, {failed, onrequest: () => {}, onsaved: async() => {}});
                if (failed.length > 0) {
                    throw new Error("Failed to load the gem value");
                }
            }
            await this.#refresh(this.listings);
            if (this.gems === null) {
                this.error = "Steam gave no gem value for the foil cards of this game. You can try again in about half an hour.";
            } else if (this.gems > 0 && !this.sack) {
                const currency = CurrencyManager.storeCurrency; // the saved price can be in the one from before
                const sack = await MarketBids.getSavedOrFetch(753, SackHash, undefined, {currency});
                if (sack.currency !== currency) {
                    this.error = "Steam gave the price of a Sack of Gems in another currency. Reload this page, then try again.";
                }
            }
        } catch (e) {
            console.error(e);
            this.error = getLoadError(e, "Couldn't load the gem value. Wait a minute, then try again.");
        }
        await this.#refresh(this.listings);
        this.isLoading = false;
    }

    get isKnown(): boolean {
        return this.gems !== null && this.sack !== null && this.sack.lowestListing > 0;
    }

    /** What the gems of one card cost in a sack */
    get value(): number {
        return this.isKnown ? getGemsCost(this.gems!, this.sack!.lowestListing) : 0;
    }

    /** The ones that cost less than their gems, the most saved first */
    get cheap(): Array<Omit<FoilListing, "card"> & {saved: number}> {
        return this.listings
            .map(({card, ...listing}) => card.listing
                ? {...listing, price: card.listing.price ?? Infinity, forSale: card.listing.forSale}
                : listing)
            .map(listing => ({...listing, saved: this.value - listing.price}))
            .filter(({saved}) => saved > 0)
            .sort((a, b) => b.saved - a.saved);
    }

    getSaved(marketHash: string): number|null {
        return this.cheap.find(listing => listing.marketHash === marketHash)?.saved ?? null;
    }
}
