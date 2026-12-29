import type CGameCard from "@Content/Features/Community/GameCard/CGameCard";
import Feature from "@Content/Modules/Context/Feature";
import Price from "@Content/Modules/Currency/Price";
import CommunityUtils from "@Content/Modules/Community/CommunityUtils";
import CardLowestPrice from "@Content/Features/Community/GameCard/Components/CardLowestPrice.svelte";
import BadgeCompletion from "@Content/Features/Community/GameCard/Components/BadgeCompletion.svelte";
import BoosterPackPrice from "@Content/Features/Community/GameCard/Components/BoosterPackPrice.svelte";
import MissingCardBids from "@Content/Features/Community/GameCard/Components/MissingCardBids.svelte";
import CardBids from "@Content/Features/Community/GameCard/CardBids.svelte";
import {mount} from "svelte";
import RequestData from "@Content/Modules/Data/RequestData";
import CardSets from "@Content/Modules/Market/CardSets";
import SteamQueue from "@Content/Modules/Market/SteamQueue";
import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
import SessionCacheApiFacade from "@Content/Facades/SessionCacheApiFacade";
import Settings from "@Core/Storage/Settings.svelte";

export interface TMarketSearchAsset {
    asset_description: {
        market_hash_name: string,
        market_name: string,
        name: string,

    },
    strHash: string,
    strMinSellSubtotal: string,
}

export interface TMarketSearchPriceMap {
    data: {
        eResult: number,
        total_count: number,
        results: TMarketSearchAsset[]
    }
}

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
            if (index === 0) {
                mount(MissingCardBids, {target, anchor, props: {bids}});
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

    private getSearchUrl(start: number): URL {
        const currency = CurrencyManager.storeCurrency;
        const currencyInfo = CurrencyManager.getCurrencyInfo(currency);
        const lang = this.context.language?.name;

        const params = [{
            appid: 753,
            filters: {
                item_class: ["item_class_2","item_class_5"], // trading card, booster pack
                Game: [`app_${this.context.appid}`]},
                price: {eCurrency: currencyInfo.id},
                accessoryFilters: {},
                sort: 4,
                direction: 2,
                start
        }];

        const url = new URL("https://steamcommunity.com/market/actions");
        url.searchParams.set("q", "Search");
        url.searchParams.set("qp", JSON.stringify(params));
        if (lang) {
            url.searchParams.set("l", lang);
        }
        return url;
    }

    async fetchPricesMap(): Promise<TMarketSearchAsset[]|null> {
        const url = this.getSearchUrl(0);

        const cachePrefix = "cards";
        const cacheKey = url.toString();
        const cached = await SessionCacheApiFacade.get<TMarketSearchAsset[]>(cachePrefix, cacheKey);
        if (cached) {
            this.message("Prices fetched from cache");
            return cached;
        }

        try {
            const response = await SteamQueue.run(() => RequestData.getJson<TMarketSearchPriceMap>(url));
            if (response.data.eResult === 1) {
                const results = response.data.results;

                // One page holds 30 results, a game with 15 cards has 31 (cards, foils and a booster pack)
                if (results.length > 0 && results.length < response.data.total_count) {
                    try {
                        const next = await SteamQueue.run(() => RequestData.getJson<TMarketSearchPriceMap>(this.getSearchUrl(results.length)));
                        if (next.data.eResult !== 1) {
                            return results;
                        }
                        results.push(...next.data.results);
                    } catch (e) {
                        console.error(e);
                        return results; // usable, but don't cache an incomplete list
                    }
                }

                this.message("Prices fetched from market");
                SessionCacheApiFacade.set(cachePrefix, cacheKey, results);
                return results;
            }
        } catch (e) {
            console.error(e);
        }

        // TODO should cache unsuccsseful requests too?
        return null;
    }
}
