import MarketBids, {type TMarketBid} from "@Content/Modules/Market/MarketBids";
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
    loadedAt: number|null = $state(null); // of an old bid, to show its age
    listing: CurrentItem["listing"] = $state.raw(null); // null when nothing is newer than the prices this page started with

    constructor(marketHash: string) {
        this.marketHash = marketHash;
    }
}

/** Every bid is a separate request, so they are only loaded when asked for, one at a time */
export default class CardBids {

    missing: CardBid[] = $state([]);
    owned: CardBid[] = $state([]);
    now: number = $state(Date.now()); // when it was last compared with what's saved

    readonly #cards: Map<string, CardBid> = new Map();
    #queue: Promise<void> = Promise.resolve();
    #lastFailure: number = 0;
    #getItem: CurrentItems|null = null;
    #pricesAt: number = Infinity;

    /** @param prices When the ones this page starts with were loaded, null when they couldn't be */
    constructor(prices: Promise<{loadedAt: number}|null>) {
        this.refresh().catch(e => console.error(e));
        prices.then(loaded => {
            this.#pricesAt = loaded?.loadedAt ?? Infinity;
            return this.refresh(); // they're saved then
        }).catch(e => console.error(e));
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

    /** @param renew Also when there's a bid, which stays until the new one is here */
    load(card: CardBid, renew: boolean = false): Promise<void> {
        if ((!card.bid || renew) && !card.loading) {
            card.loading = true;
            card.error = null;

            const queuedAt = performance.now();
            this.#queue = this.#queue.then(() => this.#request(card, queuedAt));
        }
        return this.#queue;
    }

    /** Loads what isn't there, or was saved more than an hour ago. The page can be open for longer than that. */
    async loadFresh(cards: CardBid[]): Promise<void> {
        const isRead = await this.refresh().then(() => true, () => false); // load() says what's wrong
        for (const card of cards) {
            if (!card.loading && (card.isOld || !isRead)) {
                card.bid = null;
                card.isOld = false;
            }
            this.load(card);
        }
        await this.idle();
    }

    /** Resolves when everything asked for so far is loaded, or failed */
    async idle(): Promise<void> {
        await this.#queue;
    }

    /** The ones without a bid from the last hour */
    get missingToLoad(): CardBid[] {
        return this.missing.filter(({bid, isOld}) => !bid || isOld);
    }

    /** The same for the cards the user has */
    get ownedToLoad(): CardBid[] {
        return this.owned.filter(({bid, isOld}) => !bid || isOld);
    }

    loadMissing(): Promise<void> {
        return this.#loadAll(this.missingToLoad);
    }

    loadOwned(): Promise<void> {
        return this.#loadAll(this.ownedToLoad);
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
        const {bid, listing, outdatedBidAt} = this.#getItem(card.marketHash);
        card.listing = listing && (listing.loadedAt ?? Infinity) >= this.#pricesAt ? listing : null;
        if (bid && !isOld(bid.loadedAt, Date.now())) {
            card.bid = bid;
            card.isOld = false;
            card.error = null;
        } else if (outdatedBidAt !== null) {
            card.bid = null; // a later listing rules it out, so it has to be loaded again
            card.isOld = false;
        } else {
            if (!bid) {
                card.bid = null; // removed since, it was the user's own. Or it's more than a day old.
            }
            card.isOld = card.bid !== null;
            card.loadedAt = bid?.loadedAt ?? null;
        }
    }

    async #request(card: CardBid, queuedAt: number): Promise<void> {
        if (this.#lastFailure > queuedAt) {
            // Most likely rate limited, don't make it worse
            card.loading = false;
            return;
        }

        try {
            const outdatedBidAt = (await getCurrentItems(CommunityAppid))(card.marketHash).outdatedBidAt ?? undefined;
            const bid = await MarketBids.getSavedOrFetch(CommunityAppid, card.marketHash, undefined, {currency: null, newerThan: outdatedBidAt});
            await this.refresh();
            this.#update(card);
            card.bid = bid;
            card.isOld = false;
        } catch (e) {
            console.error(e);
            card.error = getLoadError(e, "Couldn't load the bid. Wait a minute, then try again.");
            this.#lastFailure = performance.now();
        }
        card.loading = false;
    }
}
