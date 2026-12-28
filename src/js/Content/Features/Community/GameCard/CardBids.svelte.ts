import MarketBids, {type TMarketBid} from "@Content/Modules/Market/MarketBids";

const CommunityAppid = 753;
const RequestDelay = 1000;

export class CardBid {
    readonly marketHash: string;
    bid: TMarketBid|null = $state(null);
    loading: boolean = $state(false);
    failed: boolean = $state(false);

    constructor(marketHash: string) {
        this.marketHash = marketHash;
    }
}

/** Every bid is a separate request, so they are only loaded when asked for, one at a time */
export default class CardBids {

    missing: CardBid[] = $state([]);

    #queue: Promise<void> = Promise.resolve();
    #lastRequest: number = 0;
    #lastFailure: number = 0;

    add(marketHash: string, isMissing: boolean): CardBid {
        const card = new CardBid(marketHash);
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
            card.failed = false;

            const queuedAt = performance.now();
            this.#queue = this.#queue.then(() => this.#request(card, queuedAt));
        }
        return this.#queue;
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
            card.bid = await MarketBids.getSaved(CommunityAppid, card.marketHash);
            if (!card.bid) {
                const delay = this.#lastRequest + RequestDelay - performance.now();
                if (this.#lastRequest > 0 && delay > 0) {
                    await new Promise(resolve => setTimeout(resolve, delay));
                }
                this.#lastRequest = performance.now();
                card.bid = await MarketBids.fetch(CommunityAppid, card.marketHash);
            }
        } catch (e) {
            console.error(e);
            card.failed = true;
            this.#lastFailure = performance.now();
        }
        card.loading = false;
    }
}
