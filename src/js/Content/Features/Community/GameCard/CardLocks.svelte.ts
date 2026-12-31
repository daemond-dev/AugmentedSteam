import {type InventoryItem, type InventorySummary, ItemType} from "@Background/Modules/Inventory/_types";
import {isTradeLocked} from "@Background/Modules/Inventory/tradeLock";
import InventoryApiFacade from "@Content/Facades/InventoryApiFacade";
import type {TMarketSearchAsset} from "@Content/Modules/Market/MarketSearch";
import {getReloadMessage} from "@Content/Modules/Market/loadError";
import findCardListing from "@Content/Features/Community/GameCard/findCardListing";
import ErrorParser from "@Core/Errors/ErrorParser";
import LocalStorage from "@Core/Storage/LocalStorage";

/** One kind of card on the page */
export interface PageCard {
    name: string, // as on the page, it can be translated
    copies: number
}

export interface CardLock {
    until: number|null, // null when that isn't known
    copies: number
}

export interface CardStatus {
    locks: CardLock[], // the earliest first
    unchecked: number, // copies on the page that aren't in the saved items. Nothing says if they can be traded.
    listed: number, // up for sale when the items were loaded, the page may count these too
    locked: number, // copies on the page that are locked for certain
    isMinimum: boolean, // there can be more of them
    gone: { // some saved copies are locked and the page has fewer copies, nobody knows which ones are left
        saved: number
    }|null
}

function getPlainName(name: string): string {
    return name.replace(/ \((?:Trading Card|Foil|Foil Trading Card)\)$/, "").replace(/\(\d+\)/g, "").trim();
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
    #listings: TMarketSearchAsset[]|null|undefined = $state.raw(); // undefined until they're loaded, null when that failed
    #now: number = $state(Date.now());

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
        this.#listed = (await LocalStorage.get("listed_items"))?.[this.#steamId]?.items ?? {};
        this.#now = Date.now();
        this.isRead = true;
    }

    /** One request for every 2,000 items */
    async load(): Promise<void> {
        this.loading = true;
        this.error = null;
        try {
            const loaded = await InventoryApiFacade.getItems(true);
            if (loaded.steamId === this.#steamId) {
                this.summary = loaded;
                await this.refresh();
            } else {
                this.error = "You signed in to another account since this page opened. Reload the page to see its cards.";
            }
        } catch (e) {
            console.error(e);
            this.error = this.#getMessage(e);
        }
        this.loading = false;
    }

    /** The items are loaded in the background, only the text of its error gets here */
    #getMessage(e: unknown): string {
        const {name, message} = ErrorParser.parse(e instanceof Error ? e.message : "");
        if (name?.endsWith("RateLimitError") && message) {
            return message;
        }
        return name?.endsWith("LoginError")
            ? "Steam says you're signed out. Sign in, then reload this page."
            : getReloadMessage() ?? "Couldn't load your items. Wait a minute, then try again.";
    }

    readonly #items: InventoryItem[] = $derived.by(() => this.summary?.items.filter(({type, isFoil, appid, hash}) =>
        type === ItemType.TradingCard && isFoil === this.#isFoil && (appid === this.#appid || hash.startsWith(`${this.#appid}-`))
    ) ?? []);

    /** The saved names are English. On a page in another language the listings know which card it is. */
    #find(name: string): InventoryItem[]|null {
        const byName = this.#items.filter(item => getPlainName(item.name) === name || getPlainName(item.hash.replace(/^\d+-/, "")) === name);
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
                && key.includes("Foil") === this.#isFoil
                && getPlainName(key.replace(/^\d+-/, "")) === name))
            .reduce((sum, [, copies]) => sum + copies, 0);
    }

    /** Null without saved items, and while it isn't known which one this card is */
    getStatus({name, copies}: PageCard): CardStatus|null {
        const items = this.summary ? this.#find(name) : null;
        if (!items) {
            return null;
        }

        const assets = items.flatMap(item => item.assets);
        const saved = assets.reduce((sum, asset) => sum + asset.amount, 0);
        const locked = assets.filter(asset => isTradeLocked(asset, this.#now));
        const lockedCopies = locked.reduce((sum, asset) => sum + asset.amount, 0);
        // Together by day, that's all that is shown
        const locks: Map<string, CardLock> = new Map();
        for (const {tradableAt, amount} of locked) {
            const key = tradableAt ? new Date(tradableAt).toDateString() : "";
            const lock = locks.get(key);
            locks.set(key, {until: tradableAt ?? null, copies: (lock?.copies ?? 0) + amount});
        }
        const missing = Math.max(0, saved - copies);
        const unchecked = Math.max(0, copies - saved);
        const certain = Math.max(0, lockedCopies - missing); // the missing ones can all be locked ones, made into a badge or gems
        return {
            locks: Array.from(locks.values()).sort((a, b) => (a.until ?? Infinity) - (b.until ?? Infinity)),
            unchecked,
            listed: unchecked > 0 ? this.#getListed(name) : 0,
            locked: certain,
            isMinimum: certain < Math.min(copies, lockedCopies),
            gone: missing > 0 && lockedCopies > 0 ? {saved} : null
        };
    }

    readonly totals = $derived.by(() => {
        const statuses = this.#cards.map(card => this.getStatus(card));
        const known = statuses.filter(status => status !== null);
        const locks = known.flatMap(status => status.locks);
        return {
            isPending: known.length < statuses.length,
            locked: known.reduce((sum, {locked}) => sum + locked, 0),
            isMinimum: known.some(({isMinimum}) => isMinimum),
            unchecked: known.reduce((sum, {unchecked}) => sum + unchecked, 0),
            hasGone: known.some(({gone}) => gone !== null),
            hasDates: locks.some(({until}) => until !== null),
            // Saved by an older version, the date comes with the next load
            hasUnread: this.#items.some(({assets}) => assets.some(({isTradable, tradableAt}) => !isTradable && tradableAt === undefined))
                && locks.some(({until}) => until === null)
        };
    });

    /** About how many a load takes, items can have come or gone since the last one. Null when nothing is saved. */
    get requests(): number|null {
        if (!this.summary) {
            return null;
        }
        // Older saved items don't have the count. What's up for sale is in Steam's reply too, but not in the items.
        const count = this.summary.assetCount ?? this.summary.items.reduce((sum, {assets}) => sum + assets.length, 0)
            + Object.values(this.#listed).reduce((sum, copies) => sum + copies, 0);
        return Math.max(1, Math.ceil(count / 2000));
    }
}
