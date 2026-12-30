import MarketBids, {type TMarketBid} from "@Content/Modules/Market/MarketBids";
import {RateLimitError} from "@Content/Modules/Market/SteamQueue";

const CommunityAppid = 753;

export class CardBid {
    readonly marketHash: string;
    bid: TMarketBid|null = $state(null);
    loading: boolean = $state(false);
    error: string|null = $state(null);

    constructor(marketHash: string) {
        this.marketHash = marketHash;
    }
}

/** Every bid is a separate request, so they are only loaded when asked for, one at a time */
export default class CardBids {

    missing: CardBid[] = $state([]);

    readonly #cards: Map<string, CardBid> = new Map();
    #queue: Promise<void> = Promise.resolve();
    #lastFailure: number = 0;

    /** The same card for the same item */
    add(marketHash: string, isMissing: boolean): CardBid {
        const existing = this.#cards.get(marketHash);
        if (existing) {
            if (isMissing && !this.missing.includes(existing)) {
                this.missing.push(existing);
            }
            return existing;
        }
        const card = new CardBid(marketHash);
        this.#cards.set(marketHash, card);
        MarketBids.getSaved(CommunityAppid, marketHash)
            .then(bid => card.bid ??= bid)
            .catch(e => console.error(e));

        if (isMissing) {
            this.missing.push(card);
        }
        return card;
    }

    load(card: CardBid): Promise<void> {
        if (!card.bid && !card.loading) {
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
                card.bid = await MarketBids.getSaved(CommunityAppid, card.marketHash);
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

    async loadMissing(): Promise<void> {
        await Promise.all(this.missing.map(card => this.load(card)));
    }

    async #request(card: CardBid, queuedAt: number): Promise<void> {
        if (this.#lastFailure > queuedAt) {
            // Most likely rate limited, don't make it worse
            card.loading = false;
            return;
        }

        try {
            card.bid = await MarketBids.getSavedOrFetch(CommunityAppid, card.marketHash);
        } catch (e) {
            console.error(e);
            card.error = e instanceof RateLimitError
                ? e.message
                : "Couldn't load the bid. Wait a minute, then try again.";
            this.#lastFailure = performance.now();
        }
        card.loading = false;
    }
}
