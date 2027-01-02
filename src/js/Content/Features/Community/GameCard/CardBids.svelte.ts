import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
import MarketBids, {OrderMaxAge, type TMarketBid} from "@Content/Modules/Market/MarketBids";
import {isOld} from "@Content/Modules/Market/age";
import type {CurrentItem} from "@Content/Modules/Market/bidPrice";
import {getCurrentItems, type CurrentItems} from "@Content/Modules/Market/savedMarket";
import {getLoadError} from "@Content/Modules/Market/loadError";

const CommunityAppid = 753;

export class CardBid {
    readonly marketHash: string;
    bid: TMarketBid|null = $state(null);
    loading: boolean = $state(false);
    error: string|null = $state(null);
    isOld: boolean = $state(false); // loaded more than an hour ago
    loadedAt: number|null = $state(null); // of a saved bid, to show its age
    staleAt: number|null = $state(null); // when a saved bid should be loaded again
    listing: CurrentItem["listing"] = $state.raw(null); // null when nothing is newer than the prices this page started with

    constructor(marketHash: string) {
        this.marketHash = marketHash;
    }
}

/** Every bid is a separate request, so they are only loaded when asked for, one at a time */
export default class CardBids {

    missing: CardBid[] = $state([]);
    owned: CardBid[] = $state([]);
    missingLoading: CardBid[]|null = $state.raw(null); // the ones asked for together, until the last one is done
    ownedLoading: CardBid[]|null = $state.raw(null);
    now: number = $state(Date.now()); // when it was last compared with what's saved

    readonly #cards: Map<string, CardBid> = new Map();
    #queue: Promise<void> = Promise.resolve();
    #lastFailure: number = 0;
    #getItem: CurrentItems|null = null;
    #pricesAt: number = Infinity;

    /** @param prices When the ones this page starts with were loaded, null when they couldn't be */
    constructor(prices: Promise<{loadedAt: number}|null>) {
        this.refresh().catch(e => console.error(e));
        prices.then(loaded => this.setPricesAt(loaded?.loadedAt ?? Infinity)) // they're saved then
            .catch(e => console.error(e));
    }

    /** Only newer listings count next to the prices the page shows */
    setPricesAt(loadedAt: number): Promise<void> {
        this.#pricesAt = loadedAt;
        return this.refresh();
    }

    /**
     * The same card for the same item
     * @param list Whether it's one of the cards that are loaded together, null for other items
     */
    add(marketHash: string, list: "missing"|"owned"|null): CardBid {
        const card = this.#cards.get(marketHash) ?? this.#create(marketHash);
        if (list && !this[list].includes(card)) {
            this[list].push(card);
        }
        return card;
    }

    #create(marketHash: string): CardBid {
        const card = new CardBid(marketHash);
        this.#cards.set(marketHash, card);
        this.#update(card);
        return card;
    }

    /**
     * @param renew Also when there's a bid, which stays until the new one is here
     * @param newerThan Doesn't take a saved one that was loaded then or before
     */
    load(card: CardBid, renew: boolean = false, newerThan: number = 0): Promise<void> {
        if ((!card.bid || renew) && !card.loading) {
            card.loading = true;
            card.error = null;

            const queuedAt = performance.now();
            this.#queue = this.#queue.then(() => this.#request(card, queuedAt, newerThan));
        }
        return this.#queue;
    }

    /** Whether an order can be filled in with its bid. One in another currency is asked for again. */
    isForOrder({bid, loadedAt}: CardBid): boolean {
        return bid !== null && bid.currency === CurrencyManager.storeCurrency && (loadedAt === null || loadedAt > this.now - OrderMaxAge);
    }

    /**
     * Loads what isn't there, or is too old for an order. An old one stays until the new one is here.
     * @returns false when one of them failed
     */
    async loadForOrder(cards: CardBid[]): Promise<boolean> {
        const isRead = await this.refresh().then(() => true, () => false); // load() says what's wrong
        const startedAt = Date.now();
        const asked = cards.filter(card => !isRead || !this.isForOrder(card));
        for (const card of asked) {
            const isForeign = card.bid !== null && card.bid.currency !== CurrencyManager.storeCurrency;
            this.load(card, true, isForeign ? startedAt : startedAt - OrderMaxAge);
        }
        await this.idle();
        return cards.every(({bid}) => bid !== null) && asked.every(({error, loadedAt}) => !error && (loadedAt === null || loadedAt > startedAt - OrderMaxAge));
    }

    /** What's shown goes by the time, the page can be open for long */
    tick(): void {
        this.now = Date.now();
    }

    /** Resolves when everything asked for so far is loaded, or failed */
    async idle(): Promise<void> {
        await this.#queue;
    }

    /** The ones without a bid, or with a stale one */
    get missingToLoad(): CardBid[] {
        return this.#getToLoad(this.missing);
    }

    /** The same for the cards the user has */
    get ownedToLoad(): CardBid[] {
        return this.#getToLoad(this.owned);
    }

    /** Never loaded first, then the ones that are the most overdue for how often they sell */
    #getToLoad(cards: CardBid[]): CardBid[] {
        return cards
            .map(card => ({card, overdue: this.#getOverdue(card)}))
            .filter(({overdue}) => overdue >= 1)
            .sort((a, b) => a.overdue === b.overdue ? 0 : b.overdue - a.overdue)
            .map(({card}) => card);
    }

    /** 1 or more when it should be loaded again */
    #getOverdue({bid, loadedAt, staleAt}: CardBid): number {
        if (!bid) {
            return Infinity;
        }
        return loadedAt === null || staleAt === null ? 0 : (this.now - loadedAt) / (staleAt - loadedAt);
    }

    async loadMissing(): Promise<void> {
        this.missingLoading = this.missingToLoad;
        await this.#loadAll(this.missingLoading);
        this.missingLoading = null;
    }

    async loadOwned(): Promise<void> {
        this.ownedLoading = this.ownedToLoad;
        await this.#loadAll(this.ownedLoading);
        this.ownedLoading = null;
    }

    async #loadAll(cards: CardBid[]): Promise<void> {
        for (const card of cards) {
            this.load(card, true); // takes one that another tab saved meanwhile
        }
        await this.idle();
    }

    /** Takes the bids and prices other tabs saved. The page can also be open for longer than a bid is current. Sends nothing. */
    async refresh(): Promise<void> {
        this.#getItem = await getCurrentItems(CommunityAppid);
        this.now = Date.now();
        for (const card of this.#cards.values()) {
            if (!card.loading) {
                this.#update(card);
            }
        }
    }

    #update(card: CardBid): void {
        if (!this.#getItem) {
            return;
        }
        const {bid, listing} = this.#getItem(card.marketHash);
        card.listing = listing && (listing.loadedAt ?? Infinity) >= this.#pricesAt ? listing : null;
        card.bid = bid; // null when a later listing rules it out, or it was the user's own and is gone
        card.isOld = isOld(bid?.loadedAt, this.now);
        card.loadedAt = bid?.loadedAt ?? null;
        card.staleAt = bid?.staleAt ?? null;
        if (bid && !card.isOld) {
            card.error = null;
        }
    }

    async #request(card: CardBid, queuedAt: number, newerThan: number): Promise<void> {
        if (this.#lastFailure > queuedAt) {
            // Most likely rate limited, don't make it worse
            card.loading = false;
            return;
        }

        try {
            const outdatedBidAt = (await getCurrentItems(CommunityAppid))(card.marketHash).outdatedBidAt ?? 0;
            const bid = await MarketBids.getSavedOrFetch(CommunityAppid, card.marketHash, undefined, {currency: null, newerThan: Math.max(outdatedBidAt, newerThan)});
            await this.refresh();
            this.#update(card);
            card.bid = bid;
            card.isOld = false;
            card.staleAt = null; // in case it couldn't be saved, the next refresh has it otherwise
        } catch (e) {
            console.error(e);
            card.error = getLoadError(e, "Couldn't load the bid. Wait a minute, then try again.");
            this.#lastFailure = performance.now();
        }
        card.loading = false;
    }
}
