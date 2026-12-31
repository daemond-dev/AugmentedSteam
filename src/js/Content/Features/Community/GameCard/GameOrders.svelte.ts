import BuyOrders, {type TBuyOrder} from "@Content/Modules/Market/BuyOrders";
import OwnAccounts, {type OwnOrder} from "@Content/Modules/Market/OwnAccounts";
import {getLoadError} from "@Content/Modules/Market/loadError";

const CommunityAppid = 753;
const PackSuffix = " Booster Pack";
const OwnedMaxAge = 5 * 60 * 1000;

function findCard(orders: TBuyOrder[], appid: number, name: string, isFoil: boolean): TBuyOrder|null {
    return orders.find(({marketHash}) => {
        const suffix = marketHash.match(/ \((?:Trading Card|Foil|Foil Trading Card)\)$/)?.[0] ?? "";
        return suffix.includes("Foil") === isFoil
            && [marketHash, marketHash.slice(0, marketHash.length - suffix.length)].includes(`${appid}-${name}`);
    }) ?? null;
}

/** When Steam made this page. The back button can show it as it was, in a new document. */
function getPageTime(): number {
    const key = `as_page_time_${location.pathname}${location.search}`;
    const [entry] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
    if (entry?.type === "back_forward") {
        return Number(sessionStorage.getItem(key) ?? performance.timeOrigin);
    }
    sessionStorage.setItem(key, String(performance.timeOrigin));
    return performance.timeOrigin;
}

export interface OwnedCard {
    name: string,
    marketHash: string|null // when it's for sale
}

/** The user's active buy orders for one game's cards and booster packs */
export default class GameOrders {

    error: string|null = $state(null);
    loading: boolean = $state(false);
    loadedAt: number|null = $state(null); // of the saved list, only for a closed market
    #orders: TBuyOrder[] = $state.raw([]);
    #seen: ReadonlySet<string> = $state.raw(new Set());
    #isLoaded: boolean = $state(false);
    #others: ReadonlyMap<string, OwnOrder[]> = $state.raw(new Map());
    readonly #pageTime: number = getPageTime();

    readonly #steamId: string;
    readonly #appid: number;
    readonly #isFoil: boolean;
    readonly #owned: Promise<OwnedCard[]>;

    /** @param owned The cards the user has */
    constructor(steamId: string, appid: number, isFoil: boolean, owned: Promise<OwnedCard[]>) {
        this.#steamId = steamId;
        this.#appid = appid;
        this.#isFoil = isFoil;
        this.#owned = owned;
    }

    async load(): Promise<void> {
        this.loading = true;
        this.error = null;
        await this.#loadOthers();
        try {
            await this.#addPlaced();
            this.#set(await this.#getOrders());
            this.#isLoaded = true;
        } catch (e) {
            console.error(e);
            this.error = getLoadError(e, "Wait a minute, then try again.");
        }
        this.loading = false;
    }

    /**
     * Steam doesn't tell when an order is filled. Having a card with an order can mean that, so the saved list is only used
     * for a few minutes then. A card that was used for a badge since the last visit can't have been filled for the next one.
     */
    async #getOrders(): Promise<TBuyOrder[]> {
        const key = `as_owned_orders_${this.#appid}_${this.#isFoil}`;
        const before: string[] = JSON.parse(sessionStorage.getItem(key) ?? "[]");
        const owned = await this.#owned;
        const getOrdered = (orders: TBuyOrder[]) => owned
            .map(({name, marketHash}) => orders.find(order => marketHash
                ? order.marketHash === marketHash
                : order === findCard(orders, this.#appid, name, this.#isFoil))?.marketHash)
            .filter(hash => hash !== undefined);

        let orders = await BuyOrders.getSaved(this.#steamId);
        if (orders) {
            const ordered = getOrdered(orders);
            const isUsed = orders.some(({marketHash}) => before.includes(marketHash) && !ordered.includes(marketHash));
            if (isUsed || ordered.length > 0) {
                try {
                    orders = await BuyOrders.getSavedOrFetch(this.#steamId, isUsed ? 0 : OwnedMaxAge);
                } catch (e) {
                    console.error(e); // the saved list is still less than an hour old
                    return orders;
                }
            }
        } else {
            orders = await BuyOrders.getSavedOrFetch(this.#steamId);
        }
        sessionStorage.setItem(key, JSON.stringify(getOrdered(orders)));
        return orders;
    }

    /** For a closed market, whose orders can't be filled anymore. They're shown from an old list too, with its age. Sends nothing. */
    async showSaved(): Promise<void> {
        this.loadedAt = await BuyOrders.getLoadedAt(this.#steamId);
        this.#isLoaded = this.loadedAt !== null;
        await this.refresh();
    }

    /** What changed in other tabs. Sends nothing. */
    async refresh(): Promise<void> {
        await this.#loadOthers();
        await this.#addPlaced();
        // After a failed load an old list would look like the current one
        const saved = this.#isLoaded ? await BuyOrders.getLatest(this.#steamId) : await BuyOrders.getSaved(this.#steamId);
        if (saved) {
            this.#set(saved);
            this.#isLoaded = true;
            this.error = null;
        }
    }

    /** What the user's other accounts want to buy, saved when each was signed in. Sends nothing, and the page works without it. */
    async #loadOthers(): Promise<void> {
        try {
            this.#others = new Map(Array.from(await OwnAccounts.getOrders(this.#steamId), ([hash, orders]) => (
                [hash, orders.filter(({steamId}) => steamId !== this.#steamId)] as const
            )).filter(([hash, orders]) => orders.length > 0 && hash.startsWith(`${this.#appid}-`)));
        } catch (e) {
            console.error(e);
        }
    }

    getOthers(marketHash: string): OwnOrder[] {
        return this.#others.get(marketHash) ?? [];
    }

    async #addPlaced(): Promise<void> {
        const placed = await BuyOrders.getPlacedSince(this.#steamId, this.#pageTime);
        this.#seen = new Set([...this.#seen, ...placed]);
    }

    /** Without the list, nobody knows if an order is still active */
    get isLoaded(): boolean {
        return this.#isLoaded;
    }

    #set(orders: TBuyOrder[]): void {
        this.#orders = orders.filter(({appid, marketHash}) =>
            appid === CommunityAppid && marketHash.startsWith(`${this.#appid}-`)
        );
        this.#seen = new Set([...this.#seen, ...this.#orders.map(({marketHash}) => marketHash)]);
    }

    get pack(): TBuyOrder|null {
        return this.#orders.find(({marketHash}) => marketHash.endsWith(PackSuffix)) ?? null;
    }

    /** Also when it's gone since the page was opened. It could be filled, and the page doesn't show the card as owned until it's loaded again. */
    had(marketHash: string): boolean {
        return this.#seen.has(marketHash);
    }

    has(marketHash: string): boolean {
        return this.#orders.some(order => order.marketHash === marketHash);
    }

    /** By name when the card isn't for sale, only listings give the exact market hash */
    getCard(marketHash: string|null, name: string, isFoil: boolean): TBuyOrder|null {
        return marketHash
            ? this.#orders.find(order => order.marketHash === marketHash) ?? null
            : findCard(this.#orders, this.#appid, name, isFoil);
    }
}
