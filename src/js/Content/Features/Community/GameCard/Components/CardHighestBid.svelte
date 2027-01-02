<script lang="ts">
    import {L} from "@Core/Localization/Localization";
    import {__loading} from "@Strings/_strings";
    import Price from "@Content/Modules/Currency/Price";
    import {formatCopies, getTopCopies} from "@Content/Modules/Market/bidPrice";
    import {formatAge} from "@Content/Modules/Market/age";
    import type CardBids from "@Content/Features/Community/GameCard/CardBids.svelte";
    import type {CardBid} from "@Content/Features/Community/GameCard/CardBids.svelte";

    interface Props {
        bids: CardBids,
        card: CardBid
    }

    let { bids, card }: Props = $props();

</script>


{#snippet load(label: string)}
    {#if card.loading}
        {L(__loading)}
    {:else}
        <button type="button" class="btn_grey_grey btn_small_thin" onclick={() => bids.load(card, true)}><span>{card.error ? "Try again" : label} (1 request)</span></button>
    {/if}
{/snippet}

<div>
    <span>Highest bid:</span>
    {#if card.bid}
        {card.bid.amount > 0 ? formatCopies(new Price(card.bid.amount / 100, card.bid.currency), getTopCopies(card.bid)) : "None"}
    {:else}
        {@render load("Show")}
    {/if}
</div>
{#if card.bid && card.isOld}
    <div>
        <span>{card.loadedAt ? formatAge(card.loadedAt, bids.now) : ""}</span>
        {@render load("Update")}
    </div>
{/if}
{#if card.error}
    <p role="alert">{card.error}</p>
{/if}


<style>
    div {
        display: flex;
        flex-wrap: wrap;
        align-items: baseline;
        justify-content: space-between;
        font-size: 12px;
    }

    span {
        padding: 0 2px;
        margin-top: 2px;
    }

    button {
        margin-left: auto; /* on the right too when it doesn't fit next to the label */
        white-space: nowrap;
    }

    /* So that it fits next to the label on a phone, with two cards in a row */
    button > span {
        padding: 0 3px;
    }

    p {
        margin: 0;
        padding: 0 2px;
        font-size: 12px;
    }
</style>
