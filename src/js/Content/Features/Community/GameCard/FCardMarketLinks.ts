import type CGameCard from "@Content/Features/Community/GameCard/CGameCard";
import Feature from "@Content/Modules/Context/Feature";
import Price from "@Content/Modules/Currency/Price";
import CommunityUtils from "@Content/Modules/Community/CommunityUtils";
import CardLowestPrice from "@Content/Features/Community/GameCard/Components/CardLowestPrice.svelte";
import BadgeCompletion from "@Content/Features/Community/GameCard/Components/BadgeCompletion.svelte";
import BoosterPackBid from "@Content/Features/Community/GameCard/Components/BoosterPackBid.svelte";
import BoosterPackCraft from "@Content/Features/Community/GameCard/Components/BoosterPackCraft.svelte";
import BoosterPackCraftNote from "@Content/Features/Community/GameCard/Components/BoosterPackCraftNote.svelte";
import BoosterPackPrice from "@Content/Features/Community/GameCard/Components/BoosterPackPrice.svelte";
import MissingCardBids from "@Content/Features/Community/GameCard/Components/MissingCardBids.svelte";
import CardBids from "@Content/Features/Community/GameCard/CardBids.svelte";
import {mount} from "svelte";
import ItemPrices from "@Content/Modules/Market/ItemPrices";
import MarketSearch, {type TMarketSearchAsset} from "@Content/Modules/Market/MarketSearch";
import LocalStorage from "@Core/Storage/LocalStorage";
import CardSets, {MaxSize, MinSize} from "@Content/Modules/Market/CardSets";
import CraftableGames from "@Content/Modules/Market/CraftableGames";
import GemCosts, {GemsPerSet} from "@Content/Modules/Market/GemCosts";
import type {TMarketBid} from "@Content/Modules/Market/MarketBids";
import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
import Settings from "@Core/Storage/Settings.svelte";

export interface PackCraft {
    gems: number,
    isListed: boolean, // false when Steam didn't offer it to the user the last time
    sack: Promise<TMarketBid|null>
}

const MaxAge = 60 * 60 * 1000;

export default class FCardMarketLinks extends Feature<CGameCard> {

    override async isEnabled(): Promise<boolean> {
        return Settings.misc_community;
    }

    override async apply(): Promise<void> {
        if (this.context.saleAppids.includes(this.context.appid)) {
            return;
        }

        // Lets market pages show the gem cost without a request
        const setSize = document.querySelectorAll(".badge_card_set_card").length;
        CardSets.saveFromBadges(new Map([[this.context.appid, setSize]]))
            .catch(e => console.error(e));

        // TODO fetch automatically or on demand?
        const assets = this.fetchPricesMap();
        const bids = new CardBids();
        const pack = assets.then(list => {
            const hash = list?.find(asset => asset.strHash.endsWith(" Booster Pack"))?.strHash;
            return hash ? bids.add(hash, false) : null;
        });

        const craft = this.getCraft(setSize, assets).catch(e => {
            console.error(e);
            return null;
        });

        let badgeCompletion: BadgeCompletion|null = null;
        if (CommunityUtils.userIsOwner(this.context.user)) {
            const target = document.querySelector(".badge_content.gamecard_details");
            if (target) {
                badgeCompletion = mount(BadgeCompletion, {target}) as BadgeCompletion;
            }
        }

        const boosterTargets = [
            document.querySelector(".badge_detail_tasks > .gamecards_inventorylink")
                ?? document.querySelector(".badge_detail_tasks"),
            // "Buy remaining cards on the Market", below the owned cards
            document.querySelector(".badge_cards_to_collect > .gamecards_inventorylink")
        ];
        for (const [index, target] of boosterTargets.entries()) {
            if (!target) {
                continue;
            }

            // Place it right after Steam's own buttons, FCardExtraLinks mounts into the same node
            const nativeButton = target.querySelector(":scope > a:last-of-type");
            const anchor = nativeButton?.nextSibling ?? undefined;
            mount(BoosterPackPrice, {target, anchor, props: {assets}});
            mount(BoosterPackCraft, {target, anchor, props: {appid: this.context.appid, craft}});
            if (index === 0) {
                mount(MissingCardBids, {target, anchor, props: {bids}});
            }
            mount(BoosterPackBid, {target, props: {bids, pack}}); // on its own line, both show the same bid
            if (index === 0) {
                mount(BoosterPackCraftNote, {target, props: {craft}});
            }
        }

        const costMap = new Map<string, Price|null>();

        for (const node of document.querySelectorAll(".badge_card_set_card")) {
            let cardName = node
                .querySelector<HTMLElement>(".badge_card_set_text")!.textContent!
                .replace(/&amp;/g, "&")
                .replace(/\(\d+\)/g, "")
                .trim();

            const isUnowned = node.classList.contains("unowned");

            if (isUnowned) {
                costMap.set(cardName, null);
            }

            mount(CardLowestPrice, {
                target: node,
                props: {
                    appid: this.context.appid,
                    cardName,
                    foil: this.context.isFoil,
                    assets,
                    bids,
                    isMissing: isUnowned,
                    onprice: (price: Price) => {
                        if (isUnowned && badgeCompletion) {
                            costMap.set(cardName, price);
                            badgeCompletion.update(costMap);
                        }
                    }
                }
            });
        }
    }

    /** Null when the game has no booster packs */
    private async getCraft(setSize: number, assets: Promise<unknown>): Promise<PackCraft|null> {
        const {user, appid} = this.context;
        if (!user.isSignedIn || setSize < MinSize || setSize > MaxSize || await CardSets.isSaleEvent(appid)) {
            return null;
        }
        return {
            gems: Math.round(GemsPerSet / setSize),
            isListed: await CraftableGames.includes(user.steamId, appid) !== false,
            sack: this.fetchSack(assets)
        };
    }

    /** Saved for an hour and the same for all games. The button shows gems until it's there. */
    private async fetchSack(assets: Promise<unknown>): Promise<TMarketBid|null> {
        await assets; // the card prices come first
        try {
            return await GemCosts.getSack();
        } catch (e) {
            console.error(e);
            return null;
        }
    }

    async fetchPricesMap(): Promise<TMarketSearchAsset[]|null> {
        const language = this.context.language?.name;
        const search = {
            appids: [this.context.appid],
            types: ["item_class_2", "item_class_5"], // trading card, booster pack
            language
        };

        const cacheKey = [this.context.appid, CurrencyManager.storeCurrency, language].join("/");
        const cached = (await LocalStorage.get("set_prices"))?.[cacheKey];
        if (cached && cached.expiry > Date.now()) {
            this.message("Prices fetched from cache");
            return cached.data;
        }

        try {
            const {total, results} = await MarketSearch.loadPage(search, 0);

            // One page holds 30 results, a game with 15 cards has 31 (cards, foils and a booster pack)
            if (results.length > 0 && results.length < total) {
                try {
                    results.push(...(await MarketSearch.loadPage(search, results.length)).results);
                } catch (e) {
                    console.error(e);
                    return results; // usable, but don't cache an incomplete list
                }
            }

            this.message("Prices fetched from market");
            await this.savePrices(cacheKey, results);
            return results;
        } catch (e) {
            console.error(e);
        }

        // TODO should cache unsuccsseful requests too?
        return null;
    }

    private async savePrices(cacheKey: string, results: TMarketSearchAsset[]): Promise<void> {
        try {
            const now = Date.now();
            const saved = Object.fromEntries(
                Object.entries(await LocalStorage.get("set_prices") ?? {}).filter(([, {expiry}]) => expiry > now)
            );
            saved[cacheKey] = {
                data: results.map(({asset_description: {market_name}, eCurrency, strHash, strMinSellSubtotal}) => (
                    {asset_description: {market_name}, eCurrency, strHash, strMinSellSubtotal}
                )),
                expiry: now + MaxAge
            };
            await LocalStorage.set("set_prices", saved);
            await ItemPrices.saveFromSearch(results);
        } catch (e) {
            console.error(e); // the prices can still be shown
        }
    }
}
