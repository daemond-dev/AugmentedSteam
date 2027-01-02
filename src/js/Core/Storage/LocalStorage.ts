import browser, {type Storage as ns} from "webextension-polyfill";
import Storage, {type StorageSchema} from "./Storage";
import type {TLogin} from "@Background/Modules/Community/_types";
import type {TMarketSearchAsset} from "@Content/Modules/Market/MarketSearch";
import type {TBuyOrder} from "@Content/Modules/Market/BuyOrders";
import type {SeenListing} from "@Content/Modules/Market/SellListings";
import type {OrderPurchases} from "@Content/Modules/Market/Purchases";
import type {BadgeCostsLoad} from "@Content/Features/Community/Badges/badgeListState";
import type {BadgeVisit} from "@Content/Modules/Community/BadgeVisits";
import type {LoadRow, LoadTask} from "@Content/Modules/LoadJobs/types";
import type {InventorySummary} from "@Background/Modules/Inventory/_types";

// FIXME exports are confusing, figure out better export scheme

export interface MarketTotals { // in hundredths
    buyEvents: number,
    buyTotal: number,
    sellEvents: number,
    sellTotal: number
}

interface CacheEntry<V = unknown> {
    data: V,
    expiry: number
}

export interface LocalStorageSchema extends StorageSchema {
    login: TLogin,
    storeCountry: string,
    currency: CacheEntry<string>,
    access_token: {
        token: string,
        expiry: number
    },
    lastItadImport: {
        from: null|number,
        to: null|number
    },
    syncEvents: Array<{
        section: string,
        type: "push"|"pull",
        timestamp: number,
        count: number
    }>,
    db_cleanup: number,
    show_review_section: boolean,
    hide_login_warn_store: boolean,
    hide_login_warn_community: boolean,
    guide_tags: string[],
    market_stats4: {
        steamId: string,
        lastEvent: string|null, // newest one that's included in the totals
        totals: Record<string, MarketTotals>, // by currency
        isComplete: boolean,
        loadedAt?: number, // the last time nothing was left to load, older versions didn't save it
        pending: { // not added to the totals until every page is loaded
            newestEvent: string|null,
            totals: Record<string, MarketTotals>,
            loaded: number,
            available: number
        }|null
    },
    market_stats_others: Record<string, LocalStorageSchema["market_stats4"]>, // of the accounts used before, by Steam ID
    // expiry is an hour after it was loaded, readers that fill in an order or sell go by that. It stays saved, see MarketBids.getAllKept.
    market_bids: Record<string, CacheEntry<{
        amount: number,
        lowestListing: number,
        currency: string,
        forSale?: number,
        wanted?: number,
        bidSteps?: Array<[number, number]>, // the first prices of each side, each with its copies
        listingSteps?: Array<[number, number]>,
        isFilled?: boolean, // changed by a sale after it was loaded
        steadySince?: number // see TMarketBid
    }>>,
    // What's left of a Sack of Gems when its bid was the user's own and is gone. What gems cost only needs the listing.
    sack_listing: CacheEntry<{
        lowestListing: number,
        currency: string,
        forSale?: number,
        listingSteps?: Array<[number, number]>
    }>,
    market_bids_others: Record<string, LocalStorageSchema["market_bids"]>, // by currency, while the wallet has another one
    market_bids_forgotten: Record<string, number>, // by the same names, when an own bid was cancelled or a copy sold. An open page can still have the bids from before.
    buy_orders: { // the active ones
        steamId: string,
        orders: TBuyOrder[],
        expiry: number,
        loadedAt?: number // missing in older ones
    },
    buy_orders_others: Record<string, {orders: TBuyOrder[], loadedAt: number, expiry?: number}>, // by Steam ID, of the accounts that aren't the one in buy_orders
    listed_items: Record<string, { // by Steam ID, what each account had up for sale when its items were last loaded
        loadedAt: number,
        items: Record<string, number> // copies by market hash
    }>,
    sell_listings: Record<string, { // by Steam ID, seen on that account's own list of sell listings, see SellListings
        savedAt: number,
        listings: SeenListing[]
    }>,
    buy_orders_placed: { // also the ones that were filled or cancelled since
        steamId: string,
        times: Record<string, number> // by market hash, of Steam items
    },
    bought_items: Record<string, Record<string, OrderPurchases>>, // by Steam ID and order, of the last 9 days, see Purchases
    trade_lock_checks: Array<{ // of items bought here and loaded later, the last 20. Shows how long a lock takes, and Steam's time zone.
        boughtAt: number,
        steamTime: number // the end of the lock as Steam wrote it, read as if it was UTC
    }>,
    badge_costs: Record<string, BadgeCostsLoad>, // by Steam ID, the last time the costs of every unfinished badge were known
    badge_visits: Record<string, Record<string, BadgeVisit>>, // by Steam ID and app id, the cards that were missing on the user's own badge page
    buy_orders_changed: number, // when the user last placed or cancelled one, or one was filled
    card_sets: Record<number, {
        size: number|null,
        isCertain: boolean,
        expiry: number|null
    }>,
    craftable_games: { // older version of craftable_packs
        steamId: string,
        appids: number[]
    },
    craftable_packs: Record<string, { // by Steam ID, of every account that opened the Booster Pack Creator
        name: string,
        savedAt: number,
        gems?: {tradable: number, untradable: number}, // missing in older ones
        packs: Array<{
            appid: number,
            name: string,
            gems: number,
            availableAt: string|null, // Steam's own text
            readyAt?: number|null // the same as a time, a past one for a pack that was crafted before that. Null when the text can't be read.
        }>
    }>,
    trade_links: Record<string, {token: string|null, loadedAt: number}>, // by Steam ID, of the user's own accounts
    main_account: string, // Steam ID, what the others send goes there first
    gem_transfer: { // what the next trade offer is filled in with, see GemTransfer.ts
        from: string,
        to: string,
        kind: "sacks"|"gems"|"value"|"items",
        amount: number,
        items?: Array<{hash: string, count: number}>,
        at: number
    },
    price_currency: string, // of the saved bids
    wallet_currency: string, // read from a page with the user's wallet, "currency" can also be a guess
    badge_levels_others: Record<string, Record<string, {level: number, changedAt: number}>>, // by Steam ID, of the accounts that aren't the one in badge_levels
    gem_price_retry: number,
    gem_values: Record<string, number>, // gems an item can be turned into
    card_gems: Record<string, number>, // by game and border, "782250/1", gems any of its cards turns into
    gem_type_values: Record<string, { // by game, item type and border, "782250/16/1"
        value: number|null,
        expiry: number|null // null for the ones Steam gave, those don't change
    }>,
    item_prices: Record<string, {
        value: number|null, // null when none were for sale
        forSale?: number,
        currency: string,
        expiry: number // an hour after it was loaded. It stays saved for a day, see ItemPrices.getKeptPacks.
    }>,
    show_closed_badges: boolean, // on the page with all badges, hidden by default
    hide_covered_badges: boolean, // the same, for those with the highest bid on every missing card. Shown by default.
    game_markets: Record<string, CacheEntry<boolean>>, // by app id, false when its cards can no longer be bought or sold, whatever the expiry
    market_status: Record<string, CacheEntry<boolean>>, // false when it can no longer be bought or sold, whatever the expiry
    missing_items: Record<string, number>, // expiry of market items Steam doesn't know, a day after the answer
    sales_history: Record<string, { // by app id and market hash, "753/1000-Game Booster Pack". See RecentSales. They also say how long other numbers of the item stay good, see getStaleAges.
        count: number, // in 30 days
        median: number|null,
        longCount: number, // in 90 days
        expected: number|null,
        usual?: number|null,
        trend?: number|null, // median of 30 days / median of 90 days
        sellingDays?: number, // of the last 30
        longestGap?: number|null, // days, in 90 days
        lastSaleAt?: number|null,
        currency: string,
        loadedAt: number
    }>,
    pack_results: Record<string, // by currency, what the Boosters list found before, see PackResults. An older version saved {currency, packs}.
        Record<string, Array<{ // by app id, the last 5 days its bid was loaded, newest last
            at: number, // when the bid was loaded, one check a day, the newest
            now: number|null, // profit sold to the highest bid, this and the next two in hundredths, null when there was none to say
            listed: number|null, // profit if listed
            flip: number|null, // bought at the highest bid and listed
            sack: number // the price of a sack of gems the profits were worked out with
        }>>
    >,
    sold_counts: Record<string, CacheEntry<number> & { // in 24 hours, current for an hour
        recent?: { // written by an older version, sales_history has these now
            count: number,
            median: number|null,
            longCount?: number,
            expected?: number|null,
            usual?: number|null,
            currency: string,
            at?: number // when the history was loaded, missing in older ones
        }
    }>,
    set_prices: Record<string, CacheEntry<TMarketSearchAsset[]>>, // cards and booster pack of a game
    card_values: Record<number, { // by game, its normal cards that are for sale
        cards?: Array<{hash: string, price: number, forSale?: number}>, // lowest listings in hundredths, missing in entries of an older version
        currency: string,
        expiry: number // an hour after it was loaded. It stays saved, see CardValues.getKept.
    }>,
    card_prices: Record<string, {price: number|null, currency: string, loadedAt: number}>, // by market hash, in hundredths, of cards seen outside card_values, see CardPrices
    card_names: Record<string, string[]>, // by app id, market hashes of the normal cards seen for sale, see CardNames. Kept for good.
    gem_items: Record<number, { // by game, its cheapest background or emoticon
        hash: string|null, // null when none are cheap enough
        price: number, // in hundredths
        forSale: number|null,
        currency: string,
        expiry: number
    }>,
    gem_foils: LocalStorageSchema["gem_items"], // the same for foil cards
    item_gems: Record<string, number>, // by market hash, gems a background, emoticon or foil card turns into, 0 when it can't be
    item_gem_types: Record<string, {appid: number, itemType: number, border: number}>, // by market hash, until their gems are known
    unknown_item_gems: Record<string, number>, // by market hash, when to ask again for the ones Steam didn't say
    inventory: InventorySummary,
    items_changed: Record<string, number>, // by Steam ID, when a booster pack was made or a trade accepted, see ItemChanges
    items_retry_failed: number, // when loading them again after that failed
    kept_items: Record<string, { // by Steam ID, of the accounts that aren't signed in now. They go back to where they were, see keepItems.
        keptAt: number,
        inventory?: InventorySummary,
        placed?: Record<string, number>, // the times in buy_orders_placed
        currency?: CacheEntry<string> // of the wallet
    }>,
    badge_levels: {
        steamId: string,
        levels: Record<string, { // by appid, with "-foil" for foil badges
            level: number,
            changedAt: number // 0 until it's seen to change
        }>
    },
    missing_cards: Record<string, Record<string, { // by Steam ID and app id
        owned: string, // the cards owned at that time, the list is outdated when they change
        names: string[],
        expiry: number
    }>>,
    wallet_fees: {currency: string, minimum: number, step: number},
    steam_last_request: number,
    load_jobs: LoadRow, // loads that go on on other pages, see LoadJobs
    load_tasks: Record<string, LoadTask[]>, // by job id, apart because they're only written once
    steam_cooldown: number, // no requests until then
    sale_events: number[], // appids of the ones the user has cards of
    inventory_counts: {
        steamId: string, // whose items are counted in the database
        retryAfter: number
    },
    popular_refresh: boolean,
    expand_slider: boolean,
    workshop_state: string,
    playback_hd: boolean,
    steampeek: boolean,
    support_info: {
        data: any, // TODO fix type
        expiry: number
    },
    cachedUser?: string,
    expand_vaporlens?: boolean,
    selector_map?: any
}

class LocalStorage<Schema extends StorageSchema> extends Storage<ns.LocalStorageArea, Schema>{

    public constructor() {
        super(browser.storage.local);
    }
}

export default new LocalStorage<LocalStorageSchema>();

/* FIXME
const DEFAULTS = {
    "access_token": null,
    "lastItadImport": {"from": null, "to": null},
    "login": {"steamId": null, "profilePath": null},
    "storeCountry": null,
    "expand_slider": false,
    "market_stats": {"startListing": null, "purchaseTotal": 0, "saleTotal": 0},
    "popular_refresh": false,
    "workshop_state": "",
    "playback_hd": false,
    "show_review_section": true,
    "steampeek": false,
    "support_info": null,
    "hide_login_warn_store": false,
    "hide_login_warn_community": false,
    "review_filters": {},
    "local_storage_migration": {"store": false, "community": false, "extension": false},
};

const PERSISTENT: (keyof typeof DEFAULTS)[] = [];
*/
