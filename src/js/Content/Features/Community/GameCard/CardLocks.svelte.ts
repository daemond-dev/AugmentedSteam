import {type InventoryItem, type InventorySummary, ItemType} from "@Background/Modules/Inventory/_types";
import {isTradeLocked} from "@Background/Modules/Inventory/tradeLock";
import InventoryApiFacade from "@Content/Facades/InventoryApiFacade";
import BadgeVisits, {getPlainHash} from "@Content/Modules/Community/BadgeVisits";
import {getItemRequests, getItemsError} from "@Content/Modules/Community/itemsLoad";
import {withoutCardSuffix} from "@Content/Modules/Market/cardSuffix";
import {isFoilHash} from "@Content/Modules/Market/GemTypeValues";
import type {TMarketSearchAsset} from "@Content/Modules/Market/MarketSearch";
import {getPageTimes} from "@Content/Modules/Community/pageTime";
import Purchases, {LockAge, type Purchase} from "@Content/Modules/Market/Purchases";
import findCardListing from "@Content/Features/Community/GameCard/findCardListing";
import LocalStorage from "@Core/Storage/LocalStorage";

/** One kind of card on the page */
export interface PageCard {
    name: string, // as on the page, it can be translated
    copies: number
}

export interface CardLock {
    until: number|null, // null when that isn't known
    copies: number,
    isBought: boolean // the date comes from the time of the purchase, not from Steam
}

export interface CardStatus {
    locks: CardLock[], // the earliest first. Never more copies than the page has.
    unchecked: number, // copies on the page that aren't in the saved items and weren't bought here. Nothing says if they can be traded.
    listed: number, // up for sale when the items were loaded, the page may count these too
    locked: number, // copies on the page that are locked for certain
    possible: number, // the most that can be locked
    isLatest: boolean, // they have different dates from Steam and nobody knows which ones are left, the lock has the last one
    isUnsure: boolean // the page has fewer copies than are known, and loading the items again tells more
}

interface Lock {
    copies: number,
    until: number|null,
    isBought: boolean
}

/**
 * Which copies of the user's cards on a badge page can't be traded yet. The page only has the number of copies,
 * the rest comes from the saved items. Nothing is sent until the user asks for the items.
 */
export default class CardLocks {

    loading: boolean = $state(false);
    error: string|null = $state(null);
    isRead: boolean = $state(false); // the saved items were looked up, whether there are any or not
    isTooLarge: boolean = $state(false); // they were loaded before, but there were too many to save
    summary: InventorySummary|null = $state.raw(null);
    #listed: Record<string, number> = $state.raw({});
    #purchases: Purchase[] = $state.raw([]);
    #missingTimes: Record<string, number> = $state.raw({}); // see BadgeVisits
    #listings: TMarketSearchAsset[]|null|undefined = $state.raw(); // undefined until they're loaded, null when that failed
    #now: number = $state(Date.now());

    readonly #pageTimes: number[] = getPageTimes();
    readonly #steamId: string;
    readonly #appid: number;
    readonly #isFoil: boolean;
    readonly #cards: PageCard[];

    constructor(steamId: string, appid: number, isFoil: boolean, cards: PageCard[], listings: Promise<TMarketSearchAsset[]|null>) {
        this.#steamId = steamId;
        this.#appid = appid;
        this.#isFoil = isFoil;
        this.#cards = cards;
        listings.catch(() => null).then(list => this.#listings = list);
    }

    /** Reads what's saved, also what changed in other tabs. Sends nothing. */
    async refresh(): Promise<void> {
        const saved = await LocalStorage.get("inventory");
        if (saved?.steamId === this.#steamId) {
            // The ones loaded here can be newer, when they were too many to save
            const loadedAt = this.summary?.loadedAt ?? 0;
            if (saved.loadedAt >= loadedAt) {
                this.summary = saved;
                if (saved.loadedAt > loadedAt) {
                    this.error = null; // of a load before these
                }
            }
        } else {
            this.isTooLarge = !saved && (await LocalStorage.get("inventory_counts"))?.steamId === this.#steamId;
        }
        this.#purchases = await Purchases.get(this.#steamId);
        if (!this.#isFoil) {
            // A later visit says nothing about the copies on this page
            const first = Math.min(...this.#pageTimes);
            this.#missingTimes = Object.fromEntries(
                Object.entries(await BadgeVisits.getMissingTimes(this.#steamId, this.#appid)).filter(([, at]) => at < first)
            );
        }
        this.#listed = (await LocalStorage.get("listed_items"))?.[this.#steamId]?.items ?? {};
        this.#now = Date.now();
        this.isRead = true;
    }

    /** One request for every 2,000 items */
    async load(): Promise<void> {
        this.loading = true;
        this.error = null;
        try {
            this.summary = await InventoryApiFacade.getItems(this.#steamId, true);
            await this.refresh();
        } catch (e) {
            console.error(e);
            this.error = getItemsError(e);
        }
        this.loading = false;
    }

    readonly #items: InventoryItem[] = $derived.by(() => this.summary?.items.filter(({type, isFoil, appid, hash}) =>
        type === ItemType.TradingCard && isFoil === this.#isFoil && (appid === this.#appid || hash.startsWith(`${this.#appid}-`))
    ) ?? []);

    /** The saved names are English. On a page in another language the listings know which card it is. */
    #find(name: string): InventoryItem[]|null {
        const byName = this.#items.filter(item => withoutCardSuffix(item.name) === name || withoutCardSuffix(item.hash.replace(/^\d+-/, "")) === name);
        if (byName.length > 0) {
            return byName;
        }
        const hash = findCardListing(this.#listings ?? null, name, this.#isFoil)?.strHash;
        const byHash = this.#items.filter(item => item.hash === hash);
        return byHash.length > 0 || this.#listings !== undefined ? byHash : null;
    }

    #getListed(name: string): number {
        const hash = findCardListing(this.#listings ?? null, name, this.#isFoil)?.strHash;
        return Object.entries(this.#listed)
            .filter(([key]) => key === hash || (key.startsWith(`${this.#appid}-`)
                && isFoilHash(key) === this.#isFoil
                && withoutCardSuffix(key.replace(/^\d+-/, "")) === name))
            .reduce((sum, [, copies]) => sum + copies, 0);
    }

    /** When this page last showed no copy of the card, 0 when it never did. Null while it isn't known which card it is. */
    #getMissingAt(name: string): number|null {
        if (Object.keys(this.#missingTimes).length === 0) {
            return 0;
        }
        const hash = findCardListing(this.#listings ?? null, name, this.#isFoil)?.strHash ?? `${this.#appid}-${name}`;
        return this.#missingTimes[getPlainHash(hash)] ?? (this.#listings === undefined ? null : 0);
    }

    /** What the user bought of this card since then, null while it isn't known which one it is */
    #getPurchases(name: string, since: number): Purchase[]|null {
        const recent = this.#purchases.filter(({at, marketHash}) =>
            at > since && marketHash.startsWith(`${this.#appid}-`) && isFoilHash(marketHash) === this.#isFoil
        );
        if (recent.length === 0) {
            return [];
        }
        const hash = findCardListing(this.#listings ?? null, name, this.#isFoil)?.strHash;
        if (hash) {
            return recent.filter(({marketHash}) => marketHash === hash);
        }
        return this.#listings === undefined ? null : recent.filter(({marketHash}) => withoutCardSuffix(marketHash.replace(/^\d+-/, "")) === name);
    }

    /**
     * Everything from the market is trade locked at first.
     * @param saved Copies in the saved items
     * @param loadedAt The saved items can have what was bought before this
     */
    #getBoughtLocks(purchases: Purchase[], copies: number, saved: number, loadedAt: number): Lock[] {
        const locks: Lock[] = [];
        let extra = copies - saved;
        const add = (count: number, until: number|null) => {
            if (count > 0) {
                locks.push({copies: count, until, isBought: true});
                extra -= count;
            }
        };
        // This page can be older than the last ones, and the items can have those bought while they were loading.
        // Only copies that nothing else explains are taken for one of these.
        const [first, last] = [Math.min(...this.#pageTimes), Math.max(...this.#pageTimes)];
        const certain = purchases.filter(({isCertain, at}) => isCertain && at < last);
        const isSure = ({at}: Purchase) => at < first && at > loadedAt;
        // Copies that went into a badge can be among them. Without others, the ones bought last are left.
        for (const {at, copies: count} of certain.filter(isSure).reverse()) {
            add(saved > 0 ? count : Math.min(count, extra), at + LockAge);
        }
        for (const {at, copies: count} of certain.filter(purchase => !isSure(purchase))) {
            add(Math.min(count, extra), at + LockAge);
        }
        for (const {copies: count} of purchases.filter(({isCertain}) => !isCertain)) {
            if (count <= extra) {
                add(count, null);
            }
        }
        return locks;
    }

    /** Null while it isn't known which one of the saved items this card is, and when nothing is saved about it */
    getStatus({name, copies}: PageCard): CardStatus|null {
        const missingAt = this.#getMissingAt(name);
        if (missingAt === null) {
            return null;
        }
        const loadedAt = this.summary?.loadedAt ?? 0;
        // Without a copy after they were loaded, none of the saved ones is left
        const isReset = missingAt > loadedAt;
        const items = this.summary && !isReset ? this.#find(name) : [];
        const purchases = this.#getPurchases(name, isReset ? missingAt : this.summary?.startedAt ?? loadedAt);
        if (!items || !purchases) {
            return null;
        }

        const assets = items.flatMap(item => item.assets);
        const itemCopies = assets.reduce((sum, asset) => sum + asset.amount, 0);
        const bought = this.#getBoughtLocks(purchases, copies, itemCopies, isReset ? missingAt : loadedAt);
        const saved = itemCopies + bought.reduce((sum, lock) => sum + lock.copies, 0);
        const missing = Math.max(0, saved - copies);
        const unchecked = Math.max(0, copies - saved);
        const locked: Lock[] = [
            ...assets.filter(asset => isTradeLocked(asset, this.#now)).map(({amount, tradableAt}) => ({copies: amount, until: tradableAt ?? null, isBought: false})),
            // When copies are gone, one whose estimated time is over can't be counted on
            ...bought.filter(({until}) => missing === 0 || until === null || until > this.#now)
        ];
        const lockedCopies = locked.reduce((sum, lock) => sum + lock.copies, 0);
        // Together by day, that's all that is shown
        const locks: Map<string, CardLock> = new Map();
        for (const {until, copies, isBought} of locked) {
            const key = `${until ? new Date(until).toDateString() : ""}${isBought}`;
            const lock = locks.get(key);
            locks.set(key, {until, copies: (lock?.copies ?? 0) + copies, isBought});
        }
        const sorted = Array.from(locks.values()).sort((a, b) => (a.until ?? Infinity) - (b.until ?? Infinity));
        const certain = Math.max(0, lockedCopies - missing); // the missing ones can all be locked ones, made into a badge or gems
        const possible = Math.min(copies, lockedCopies);
        const isGone = missing > 0 && possible > 0;
        const hasBought = sorted.some(({isBought}) => isBought); // its date is an estimate, so the last date is one too
        return {
            // Which copies are left isn't known, so the ones on the page are one group, until the last date
            locks: isGone ? [{...sorted[sorted.length - 1]!, copies: possible, isBought: hasBought}] : sorted,
            unchecked,
            listed: unchecked > 0 ? this.#getListed(name) : 0,
            locked: certain,
            possible,
            isLatest: isGone && sorted.length > 1 && !hasBought && sorted.every(({until}) => until !== null),
            isUnsure: isGone && (certain < possible || sorted.length > 1)
        };
    }

    readonly totals = $derived.by(() => {
        const statuses = this.#cards.map(card => this.getStatus(card));
        const known = statuses.filter(status => status !== null);
        const locks = known.flatMap(status => status.locks);
        return {
            isPending: known.length < statuses.length,
            locked: known.reduce((sum, {locked}) => sum + locked, 0),
            possible: known.reduce((sum, {possible}) => sum + possible, 0),
            // Without saved items only purchases are known
            unchecked: known.reduce((sum, {unchecked}) => sum + unchecked, 0),
            isUnsure: known.some(({isUnsure}) => isUnsure),
            hasDates: locks.some(({until, isBought}) => until !== null && !isBought),
            hasBoughtDates: locks.some(({until, isBought}) => until !== null && isBought),
            // Saved by an older version, the date comes with the next load
            hasUnread: this.#items.some(({assets}) => assets.some(({isTradable, tradableAt}) => !isTradable && tradableAt === undefined))
                && locks.some(({until, isBought}) => until === null && !isBought)
        };
    });

    /** About how many a load takes, items can have come or gone since the last one. Null when nothing is saved. */
    get requests(): number|null {
        return this.summary && getItemRequests(this.summary, this.#listed);
    }
}
