import type CGameCard from "@Content/Features/Community/GameCard/CGameCard";
import Feature from "@Content/Modules/Context/Feature";
import Price from "@Content/Modules/Currency/Price";
import CommunityUtils from "@Content/Modules/Community/CommunityUtils";
import CardBidButtons from "@Content/Features/Community/GameCard/Components/CardBidButtons.svelte";
import CardLowestPrice from "@Content/Features/Community/GameCard/Components/CardLowestPrice.svelte";
import BadgeCompletion from "@Content/Features/Community/GameCard/Components/BadgeCompletion.svelte";
import BoosterPackBid from "@Content/Features/Community/GameCard/Components/BoosterPackBid.svelte";
import BoosterPackCraft from "@Content/Features/Community/GameCard/Components/BoosterPackCraft.svelte";
import BoosterPackCraftNote from "@Content/Features/Community/GameCard/Components/BoosterPackCraftNote.svelte";
import BidRemaining from "@Content/Features/Community/GameCard/Components/BidRemaining.svelte";
import MarketNote from "@Content/Features/Community/GameCard/Components/MarketNote.svelte";
import BoosterPackPrice from "@Content/Features/Community/GameCard/Components/BoosterPackPrice.svelte";
import MissingCardBids from "@Content/Features/Community/GameCard/Components/MissingCardBids.svelte";
import BuyOrdersError from "@Content/Features/Community/GameCard/Components/BuyOrdersError.svelte";
import FoilGems from "@Content/Features/Community/GameCard/FoilGems.svelte";
import FoilGemsNote from "@Content/Features/Community/GameCard/Components/FoilGemsNote.svelte";
import SoldCounts from "@Content/Modules/Market/SoldCounts";
import GameOrders from "@Content/Features/Community/GameCard/GameOrders.svelte";
import CardLocks from "@Content/Features/Community/GameCard/CardLocks.svelte";
import CardLockStatus from "@Content/Features/Community/GameCard/Components/CardLockStatus.svelte";
import CardLocksNote from "@Content/Features/Community/GameCard/Components/CardLocksNote.svelte";
import CardBids, {type CardBid} from "@Content/Features/Community/GameCard/CardBids.svelte";
import CardPricesAge from "@Content/Features/Community/GameCard/Components/CardPricesAge.svelte";
import SetPrices, {type SetView} from "@Content/Features/Community/GameCard/SetPrices.svelte";
import CardMenu from "@Content/Features/Community/GameCard/CardMenu.svelte";
import CardMore from "@Content/Features/Community/GameCard/Components/CardMore.svelte";
import {mount} from "svelte";
import {FreshAge, isOld, KeepAge, StaleAges} from "@Content/Modules/Market/age";
import {getStaleAges} from "@Content/Modules/Market/marketSpeed";
import CardValues from "@Content/Modules/Market/CardValues";
import ItemPrices from "@Content/Modules/Market/ItemPrices";
import MarketSearch, {MaxResultsPerPage, type TMarketSearchAsset} from "@Content/Modules/Market/MarketSearch";
import LocalStorage from "@Core/Storage/LocalStorage";
import CardSets, {MaxSize, MinSize} from "@Content/Modules/Market/CardSets";
import CraftablePacks from "@Content/Modules/Market/CraftablePacks";
import GameMarkets from "@Content/Modules/Market/GameMarkets";
import MarketStatus from "@Content/Modules/Market/MarketStatus";
import {ItemNotFoundError} from "@Content/Modules/Market/MarketBids";
import GemCosts, {GemsPerSet} from "@Content/Modules/Market/GemCosts";
import type {TMarketBid} from "@Content/Modules/Market/MarketBids";
import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
import findCardListing from "@Content/Features/Community/GameCard/findCardListing";
import BadgeVisits, {getPlainHash} from "@Content/Modules/Community/BadgeVisits";
import {getPageTime} from "@Content/Modules/Community/pageTime";
import {getCardName, isMissing} from "@Content/Modules/Community/MissingCards";
import Settings from "@Core/Storage/Settings.svelte";

export interface PackCraft {
    gems: number,
    isListed: boolean, // false when Steam didn't offer it to the user the last time
    others: Array<{label: string, readyAt: number|null}>, // the user's other accounts that can craft it
    sack: Promise<TMarketBid|null>
}

/** The booster pack of this game, as it was when the page started */
export interface PackListing {
    bid: CardBid,
    price: number, // 0 when none were for sale
    forSale?: number
}

/** "unlisted" when nothing is for sale and Steam says it could be, or doesn't know the names on this page */
export type GameMarketStatus = "open"|"closed"|"unlisted"|"unknown";

export interface LoadedPrices {
    assets: TMarketSearchAsset[],
    loadedAt: number
}

const ClosedAge = 7 * 24 * 60 * 60 * 1000; // of an empty list, a closed market has nothing new to find

export default class FCardMarketLinks extends Feature<CGameCard> {

    override async isEnabled(): Promise<boolean> {
        return Settings.misc_community;
    }

    override async apply(): Promise<void> {
        if (this.context.saleAppids.includes(this.context.appid)) {
            this.#addLocks(Promise.resolve(null), null);
            return;
        }

        // Lets market pages show the gem cost without a request
        const setSize = document.querySelectorAll(".badge_card_set_card").length;
        CardSets.saveFromBadges(new Map([[this.context.appid, setSize]]))
            .catch(e => console.error(e));

        this.#repairMarketLinks();

        // TODO fetch automatically or on demand?
        const prices = this.fetchPrices();
        const assets = prices.then(loaded => loaded?.assets ?? null);
        if (CommunityUtils.userIsOwner(this.context.user) && !this.context.isFoil) {
            this.#saveVisit(assets).catch(e => console.error(e));
        }
        const bids = new CardBids(prices);
        const shown = new SetPrices(prices, loaded => this.#getView(loaded, bids), async () => {
            const loaded = await this.reloadPrices();
            await bids.setPricesAt(loaded.loadedAt);
            await foils?.update(loaded.assets);
            return loaded;
        });
        const {status} = shown.view;
        const owned = assets.then(list => Array.from(document.querySelectorAll(".badge_card_set_card"))
            .filter(node => !isMissing(node))
            .map(node => {
                const name = getCardName(node);
                return {name, marketHash: findCardListing(list, name, this.context.isFoil)?.strHash ?? null};
            }));
        const orders = CommunityUtils.userIsOwner(this.context.user)
            ? new GameOrders(this.context.user.steamId, this.context.appid, this.context.isFoil, owned, () => {
                bids.refresh().catch(e => console.error(e));
            })
            : null;
        const ordersLoaded = orders ? this.#loadOrders(orders, status) : Promise.resolve();
        const tasks = document.querySelector(".badge_detail_tasks");
        if (tasks) {
            mount(MarketNote, {target: tasks, anchor: tasks.firstChild ?? undefined, props: {prices: shown, bids}});
        }

        const craft = this.getCraft(setSize, assets).catch(e => {
            console.error(e);
            return null;
        });

        const foils = this.context.user.isSignedIn
            ? new FoilGems(this.context.appid, assets, bids, craft.then(value => value?.sack ?? null))
            : null;
        const sales = SoldCounts.getAllRecent(753).catch(e => {
            console.error(e);
            return {};
        });

        let badgeCompletion: BadgeCompletion|null = null;
        if (CommunityUtils.userIsOwner(this.context.user)) {
            const target = document.querySelector(".badge_content.gamecard_details");
            if (target) {
                badgeCompletion = mount(BadgeCompletion, {target, props: {bids, prices: shown}}) as BadgeCompletion;
            }
        }
        // Below what the missing cards cost
        const ageTarget = document.querySelector(".badge_content.gamecard_details") ?? tasks;
        if (ageTarget) {
            mount(CardPricesAge, {
                target: ageTarget,
                anchor: ageTarget === tasks ? tasks?.firstChild ?? undefined : undefined,
                props: {prices: shown, bids}
            });
        }

        const menu = new CardMenu();
        const boosterTargets = [
            document.querySelector(".badge_detail_tasks > .gamecards_inventorylink")
                ?? document.querySelector(".badge_detail_tasks"),
            // "Buy remaining cards on the Market", below the owned cards
            document.querySelector(".badge_cards_to_collect > .gamecards_inventorylink")
        ];
        for (const [index, target] of boosterTargets.filter(target => target !== null).entries()) {

            // Place it right after Steam's own buttons, FCardExtraLinks mounts into the same node
            const nativeButton = target.querySelector(":scope > a:last-of-type");
            const anchor = nativeButton?.nextSibling ?? undefined;
            this.#addRemaining(target, anchor, shown, bids, orders, ordersLoaded, index === 0 ? menu : null);
            if (index > 0) {
                continue; // everything else is there once
            }
            mount(BoosterPackPrice, {target, anchor, props: {
                get pack() { return shown.view.pack; }
            }});
            mount(BoosterPackCraft, {target, anchor, props: {appid: this.context.appid, craft}});
            const isOwn = CommunityUtils.userIsOwner(this.context.user);
            mount(CardBidButtons, {target, anchor, props: {bids, isOwn}});
            mount(CardMore, {target, anchor, props: {menu, appid: this.context.appid, isFoil: this.context.isFoil}});
            mount(MissingCardBids, {target, props: {bids, isOwn}}); // on its own line
            mount(BoosterPackBid, {target, props: {
                bids,
                orders,
                sales,
                get pack() { return shown.view.pack; },
                get isClosed() { return shown.view.isClosed; }
            }}); // on its own line
            mount(BoosterPackCraftNote, {target, props: {craft}});
            if (foils) {
                mount(FoilGemsNote, {target, props: {foils, menu}});
            }
            if (orders) {
                mount(BuyOrdersError, {target, props: {orders}});
            }
        }

        const costMap = new Map<string, {price: Price|null, card: CardBid}|null>();

        for (const node of document.querySelectorAll(".badge_card_set_card")) {
            const cardName = getCardName(node);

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
                    get assets() { return shown.view.assets; },
                    get status() { return shown.view.status; },
                    bids,
                    orders,
                    foils: this.context.isFoil ? foils : null,
                    isMissing: isUnowned,
                    isOwned: !isMissing(node),
                    onprice: (price: Price|null, card: CardBid) => {
                        if (isUnowned && badgeCompletion) {
                            costMap.set(cardName, {price, card});
                            badgeCompletion.update(costMap);
                        }
                    }
                }
            });
        }

        this.#addLocks(assets, menu); // below the prices
    }

    #getView(prices: Promise<LoadedPrices|null>, bids: CardBids): SetView {
        const assets = prices.then(loaded => loaded?.assets ?? null);
        const status = this.getMarketStatus(prices).catch((e): GameMarketStatus => {
            console.error(e);
            return "unknown";
        });
        const pack = assets.then(list => {
            // Asset names and types are localized, the market hash is always in English
            const asset = list?.find(asset => asset.strHash.endsWith(" Booster Pack"));
            return asset ? {
                bid: bids.add(asset.strHash, null),
                price: Price.parseFromString(asset.strMinSellSubtotal)?.value ?? 0,
                forSale: asset.cSellOrders
            } : null;
        });
        return {assets, status, pack, isClosed: status.then(value => value === "closed")};
    }

    /** The page with all badges doesn't say which cards are missing, so it shows what they cost with this */
    async #saveVisit(assetsPromise: Promise<TMarketSearchAsset[]|null>): Promise<void> {
        const at = getPageTime();
        const {user, appid, language} = this.context;
        const nodes = Array.from(document.querySelectorAll(".badge_card_set_card"));
        const assets = await assetsPromise;
        const missing = nodes.filter(isMissing).map(node => {
            const name = getCardName(node);
            const hash = findCardListing(assets, name, false)?.strHash ?? (language?.name === "english" && name ? `${appid}-${name}` : null);
            return {
                hash: hash && getPlainHash(hash),
                icon: node.querySelector<HTMLImageElement>("img.gamecard")?.src.match(/\/economy\/image\/([^/?]+)/)?.[1] ?? null
            };
        });
        if (nodes.length > 0 && missing.every((card): card is {hash: string, icon: string|null} => card.hash !== null)) {
            await BadgeVisits.save(user.steamId, appid, {at, size: nodes.length, missing});
        }
    }

    /** Which of the user's cards can't be traded yet, from the saved items */
    #addLocks(assets: Promise<TMarketSearchAsset[]|null>, menu: CardMenu|null): void {
        if (!CommunityUtils.userIsOwner(this.context.user)) {
            return;
        }
        const nodes = Array.from(document.querySelectorAll(".badge_card_set_card"));
        const owned = nodes.map(node => ({
            node,
            card: {
                name: getCardName(node),
                copies: Number(node.querySelector(".badge_card_set_text_qty")?.textContent?.match(/\d+/)?.[0] ?? 0)
            }
        })).filter(({card}) => card.copies > 0);
        if (owned.length === 0) {
            return;
        }

        const locks = new CardLocks(this.context.user.steamId, this.context.appid, this.context.isFoil, owned.map(({card}) => card), assets);
        for (const {node, card} of owned) {
            mount(CardLockStatus, {target: node, props: {locks, card}});
        }
        const target = document.querySelector(".badge_detail_tasks > .gamecards_inventorylink") ?? document.querySelector(".badge_detail_tasks");
        if (target) {
            mount(CardLocksNote, {target, props: {locks, menu}});
        }

        const refresh = () => locks.refresh().catch(e => console.error(e));
        refresh();
        document.addEventListener("visibilitychange", () => {
            if (document.visibilityState === "visible") {
                refresh();
            }
        });
    }

    /** The prices come first. Orders of a closed market can't be filled, so only the saved ones are shown and none are loaded. */
    async #loadOrders(orders: GameOrders, status: Promise<GameMarketStatus>): Promise<void> {
        if (await status === "closed") {
            await orders.showSaved();
            return;
        }
        await orders.load();
        document.addEventListener("visibilitychange", () => {
            if (document.visibilityState === "visible") {
                orders.refresh().catch(e => console.error(e));
            }
        });
    }

    /** Some of these links lead to Steam's image server, which sends the browser back here. That loses the hash. */
    #repairMarketLinks(): void {
        for (const link of document.querySelectorAll<HTMLAnchorElement>('a[href*=".steamstatic.com/market/"]')) {
            link.href = link.href.replace(/^https:\/\/community\.[a-z]+\.steamstatic\.com\/market\//, "https://steamcommunity.com/market/");
        }
    }

    /** Steam's "Buy remaining cards on the Market" and the buttons to bid on them. That link has their exact names. */
    #addRemaining(
        target: Element,
        anchor: Node|undefined,
        shown: SetPrices,
        bids: CardBids,
        orders: GameOrders|null,
        ordersLoaded: Promise<void>,
        menu: CardMenu|null
    ): void {
        const link = target.querySelector<HTMLAnchorElement>(':scope > a[href*="/market/multibuy"]');
        if (!link) {
            return;
        }
        const {searchParams} = new URL(link.href);
        const quantities = searchParams.getAll("qty[]");
        const hashes = searchParams.getAll("items[]").filter((_, i) => Number(quantities[i] ?? 1) > 0);
        if (hashes.length > 0) {
            mount(BidRemaining, {target, anchor, props: {
                link,
                hashes,
                bids,
                orders,
                ordersLoaded,
                menu,
                get assets() { return shown.view.assets; },
                get status() { return shown.view.status; }
            }});
        }
    }

    /** Only sends a request when nothing of the game is for sale and it isn't known why */
    private async getMarketStatus(prices: Promise<LoadedPrices|null>): Promise<GameMarketStatus> {
        const {appid} = this.context;
        const loaded = await prices;
        if (!loaded) {
            return "unknown"; // couldn't be loaded
        }
        const hasListings = loaded.assets.length > 0;
        // It can have closed since old prices were loaded
        if ((!hasListings || isOld(loaded.loadedAt, Date.now())) && (await GameMarkets.getSaved()).get(appid) === false) {
            return "closed";
        }
        if (hasListings) {
            return "open";
        }

        // Steam only knows the English names, and a renamed game's pack keeps its old one. One of these is usually right.
        // The link to buy the remaining cards has exact ones.
        const link = document.querySelector<HTMLAnchorElement>('a[href*="/market/multibuy"]');
        const exact = link && new URL(link.href).searchParams.get("items[]");
        const node = document.querySelector(".badge_card_set_card");
        const card = node && getCardName(node);
        const game = document.querySelector(`.profile_small_header_texture a[href*="/gamecards/${appid}"]`)?.textContent?.trim();
        for (const hash of [exact || (card && `${appid}-${card}`), game && `${appid}-${game} Booster Pack`]) {
            if (!hash) {
                continue;
            }
            try {
                return await MarketStatus.getSavedOrFetch(753, hash) ? "unlisted" : "closed";
            } catch (e) {
                if (!(e instanceof ItemNotFoundError)) {
                    throw e;
                }
            }
        }
        return "unlisted";
    }

    /** Null when the game has no booster packs */
    private async getCraft(setSize: number, assets: Promise<unknown>): Promise<PackCraft|null> {
        const {user, appid} = this.context;
        if (!user.isSignedIn || setSize < MinSize || setSize > MaxSize || await CardSets.isSaleEvent(appid)) {
            return null;
        }
        const isListed = await CraftablePacks.includes(user.steamId, appid) !== false;
        return {
            gems: Math.round(GemsPerSet / setSize),
            isListed,
            others: isListed ? [] : await CraftablePacks.getOtherCrafters(user.steamId, appid),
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

    private get cacheKey(): string {
        return [this.context.appid, CurrencyManager.storeCurrency, this.context.language?.name].join("/");
    }

    /** Old ones are better than none when new ones can't be loaded, the page shows their age */
    private async fetchPrices(): Promise<LoadedPrices|null> {
        const getCurrent = async () => {
            const saved = await this.getSavedPrices();
            return saved && await this.isCurrent(saved) ? saved : null;
        };
        try {
            return await getCurrent() ?? await this.lockPrices(async () => await getCurrent() ?? await this.loadPrices());
        } catch (e) {
            console.error(e);
            return this.getSavedPrices();
        }
    }

    /** When the user asks for newer ones */
    private reloadPrices(): Promise<LoadedPrices> {
        return this.lockPrices(async () => {
            const saved = await this.getSavedPrices();
            return saved && !isOld(saved.loadedAt, Date.now()) ? saved : this.loadPrices(); // another tab can have loaded them
        });
    }

    /** The normal and the foil badge can be opened in two tabs at once. The second one waits until the first one saved the prices. */
    private async lockPrices(callback: () => Promise<LoadedPrices>): Promise<LoadedPrices> {
        return await navigator.locks.request(`as_set_prices/${this.cacheKey}`, callback);
    }

    private async getSavedPrices(): Promise<LoadedPrices|null> {
        const saved = (await LocalStorage.get("set_prices"))?.[this.cacheKey];
        const loadedAt = (saved?.expiry ?? 0) - FreshAge;
        return saved && loadedAt > Date.now() - KeepAge ? {assets: saved.data, loadedAt} : null;
    }

    /** Until the card that sells most often should be loaded again */
    private async isCurrent({assets, loadedAt}: LoadedPrices): Promise<boolean> {
        const now = Date.now();
        if (assets.length === 0) {
            const isClosed = (await GameMarkets.getSaved()).get(this.context.appid) === false;
            return !isOld(loadedAt, now, isClosed ? ClosedAge : StaleAges.daily);
        }
        const getStaleAge = await getStaleAges(753);
        return !isOld(loadedAt, now, Math.min(...assets.map(({strHash}) => getStaleAge(strHash))));
    }

    private async loadPrices(): Promise<LoadedPrices> {
        const search = {
            appids: [this.context.appid],
            types: ["item_class_2", "item_class_5"], // trading card, booster pack
            count: MaxResultsPerPage,
            language: this.context.language?.name
        };
        const {total, results} = await MarketSearch.loadPage(search, 0);

        // One page is enough for cards, foils and a booster pack, unless Steam returns fewer than asked for
        if (results.length > 0 && results.length < total) {
            try {
                results.push(...(await MarketSearch.loadPage(search, results.length)).results);
            } catch (e) {
                console.error(e);
                return {assets: results, loadedAt: Date.now()}; // usable, but don't cache an incomplete list
            }
        }

        this.message("Prices fetched from market");
        const loadedAt = Date.now();
        await this.savePrices(results, loadedAt);
        return {assets: results, loadedAt};
    }

    private async savePrices(results: TMarketSearchAsset[], loadedAt: number): Promise<void> {
        try {
            // Badge pages of other games write to the same list
            await navigator.locks.request("as_set_prices", async () => {
                const saved = Object.fromEntries(
                    Object.entries(await LocalStorage.get("set_prices") ?? {})
                        .filter(([, {expiry}]) => expiry - FreshAge > loadedAt - KeepAge)
                );
                saved[this.cacheKey] = {
                    data: results.map(({asset_description: {market_name}, eCurrency, strHash, strMinSellSubtotal, cSellOrders}) => (
                        {asset_description: {market_name}, eCurrency, strHash, strMinSellSubtotal, cSellOrders}
                    )),
                    expiry: loadedAt + FreshAge
                };
                await LocalStorage.set("set_prices", saved);
            });
            await ItemPrices.saveFromSearch(results);
            await CardValues.saveFromSearch([this.context.appid], results);
        } catch (e) {
            console.error(e); // the prices can still be shown
        }
    }
}
