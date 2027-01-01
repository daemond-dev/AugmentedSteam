<script lang="ts">
    import type CardBids from "@Content/Features/Community/GameCard/CardBids.svelte";
    import type SetPrices from "@Content/Features/Community/GameCard/SetPrices.svelte";
    import {formatAge, isOld} from "@Content/Modules/Market/age";

    interface Props {
        prices: SetPrices,
        bids: CardBids // knows when the page was last looked at
    }

    let { prices, bids }: Props = $props();
</script>


{#await prices.view.status then status}
    {#if status === "closed"}
        <div class="closed" role="note">This game's cards and packs can no longer be bought or sold on the market.</div>
    {:else if status === "unlisted"}
        <div role="note">
            {#if isOld(prices.loadedAt, bids.now)}
                None of this game's cards or packs were for sale {formatAge(prices.loadedAt!, bids.now)}.
            {:else}
                None of this game's cards or packs are for sale right now.
            {/if}
        </div>
    {/if}
{/await}


<style>
    div {
        width: fit-content;
        box-sizing: border-box;
        max-width: 100%;
        margin: 0 0 12px;
        padding: 8px 12px;
        border: 1px solid #3d4450;
        border-radius: 3px;
        background: rgba(0, 0, 0, 0.3);
        color: #c6d4df;
        font-size: 14px;
    }

    .closed {
        border-color: #aa9149;
        background: #1f1d11;
        color: #ffd55f;
    }
</style>
