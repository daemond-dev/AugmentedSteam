<script lang="ts">
    import {BidHashes, formatStep, getBidPrice, type BidType} from "@Content/Modules/Market/bidPrice";
    import {formatCardsPrice} from "@Content/Modules/Market/packPrice";
    import type CardBids from "@Content/Features/Community/GameCard/CardBids.svelte";
    import type {CardBid} from "@Content/Features/Community/GameCard/CardBids.svelte";
    import type {GameMarketStatus} from "@Content/Features/Community/GameCard/FCardMarketLinks";

    interface Props {
        url: string, // Steam's page to buy the remaining cards
        cards: CardBid[],
        bids: CardBids,
        status: Promise<GameMarketStatus>
    }

    let { url, cards, bids, status: statusPromise }: Props = $props();

    let loading: BidType|null = $state(null);
    const loaded = $derived(cards.filter(card => card.bid).length);
    function getTotal(type: BidType): string|null {
        const amounts = cards.map(({bid}) => bid);
        const currency = amounts[0]?.currency;
        return amounts.every(bid => bid !== null && bid.currency === currency)
            ? formatCardsPrice(amounts.reduce((sum, bid) => sum + getBidPrice(bid!, type), 0) / 100, cards.length, currency)
            : null;
    }
    const error = $derived(cards.find(card => card.error && !card.bid)?.error);

    async function handleClick(type: BidType): Promise<void> {
        loading = type;
        try {
            await bids.loadFresh(cards);
        } finally {
            loading = null;
        }
        if (loaded === cards.length) {
            window.location.href = url + BidHashes[type];
        }
    }
</script>


{#await statusPromise then status}
    {#if status !== "closed"}
        {#each ["lowest", "above"] as const as type (type)}
            {@const total = getTotal(type)}
            <button type="button"
                    class="btn_grey_grey btn_medium"
                    disabled={loading !== null}
                    title="Opens Steam's order page with a bid for each card, {type === "lowest" ? "the same as" : "just above"} the highest one. {loaded < cards.length ? "Sends Steam one request per card to load the bids." : ""}"
                    onclick={() => handleClick(type)}>
                <span>
                    {#if loading === type && loaded < cards.length}
                        Loading bids, {loaded + 1} of {cards.length}
                    {:else}
                        Bid lowest {type === "above" ? `${formatStep()} ` : ""}for remaining cards{total ? ` (${total})` : ""}
                    {/if}
                </span>
            </button>
        {/each}
        {#if error}
            <span class="error" role="alert">{error}</span>
        {/if}
    {/if}
{/await}


<style>
    button {
        margin-left: 6px;
    }

    .error {
        font-size: 12px;
    }
</style>
