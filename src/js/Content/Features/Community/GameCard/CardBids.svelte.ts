import MarketBids, {type TMarketBid} from "@Content/Modules/Market/MarketBids";
import {getLoadError} from "@Content/Modules/Market/loadError";

const CommunityAppid = 753;

export class CardBid {
    readonly marketHash: string;
    bid: TMarketBid|null = $state(null);
    loading: boolean = $state(false);
    error: string|null = $state(null);
    isOld: boolean = $state(false); // loaded more than an hour ago

    constructor(marketHash: string) {
        this.marketHash = marketHash;
    }
}

/** Every bid is a separate request, so they are only loaded when asked for, one at a time */
export default class CardBids {

    missing: CardBid[] = $state([]);
    owned: CardBid[] = $state([]);

    readonly #cards: Map<string, CardBid> = new Map();
    #queue: Promise<void> = Promise.resolve();
    #lastFailure: number = 0;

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
        MarketBids.getSaved(CommunityAppid, marketHash)
            .then(bid => card.bid ??= bid)
            .catch(e => console.error(e));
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
        await Promise.all(cards.map(async card => {
            if (!card.loading) {
                card.bid = await MarketBids.getSaved(CommunityAppid, card.marketHash).catch(() => null); // load() says what's wrong
                card.isOld = false;
            }
        }));
        for (const card of cards) {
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

    /** Takes the bids other tabs saved. The page can also be open for longer than a bid is current. Sends nothing. */
    async refreshAge(): Promise<void> {
        const saved = await MarketBids.getAllSaved(CommunityAppid);
        for (const card of this.#cards.values()) {
            if (card.loading) {
                continue;
            }
            const bid = saved[card.marketHash];
            if (bid && bid.lowestListing !== undefined) { // missing in what an older version saved
                card.bid = bid;
                card.isOld = false;
                card.error = null;
            } else {
                card.isOld = card.bid !== null;
            }
        }
    }

    async #request(card: CardBid, queuedAt: number): Promise<void> {
        if (this.#lastFailure > queuedAt) {
            // Most likely rate limited, don't make it worse
            card.loading = false;
            return;
        }

        try {
            card.bid = await MarketBids.getSavedOrFetch(CommunityAppid, card.marketHash);
            card.isOld = false;
        } catch (e) {
            console.error(e);
            card.error = getLoadError(e, "Couldn't load the bid. Wait a minute, then try again.");
            this.#lastFailure = performance.now();
        }
        card.loading = false;
    }
}
