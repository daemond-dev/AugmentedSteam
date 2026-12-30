<script lang="ts">
    import {L} from "@Core/Localization/Localization";
    import {__loading} from "@Strings/_strings";
    import {formatPackPrice} from "@Content/Modules/Market/packPrice";
    import type CardBids from "@Content/Features/Community/GameCard/CardBids.svelte";
    import type {CardBid} from "@Content/Features/Community/GameCard/CardBids.svelte";

    interface Props {
        bids: CardBids,
        pack: Promise<{bid: CardBid, forSale?: number}|null>
    }

    let { bids, pack: packPromise }: Props = $props();
</script>


{#await packPromise then item}
    {#if item}
        {@const {bid: pack} = item}
        {@const forSale = pack.bid?.forSale ?? item.forSale}
        {#if forSale !== undefined}
            <div>
                <span>Booster packs for sale:</span>
                <span>{forSale.toLocaleString("en-US")}</span>
            </div>
        {/if}
        <div>
            <span>Highest booster pack bid:</span>
            {#if pack.bid}
                <span>{pack.bid.amount > 0 ? formatPackPrice(pack.bid.amount / 100, pack.bid.currency) : "No bids"}</span>
            {:else if pack.loading}
                <span>{L(__loading)}</span>
            {:else}
                <button type="button" title="Sends Steam one request." onclick={() => bids.load(pack)}>{pack.error ? "Try again" : "Show bid"}</button>
            {/if}
            {#if pack.error}
                <span role="alert">{pack.error}</span>
            {/if}
        </div>
    {/if}
{/await}


<style>
    div {
        display: flex;
        flex-wrap: wrap;
        align-items: baseline;
        gap: 0 6px;
        width: 100%;
        margin-top: 8px;
        font-size: 12px;
    }

    button {
        padding: 0;
        border: 0;
        background: none;
        font: inherit;
        color: #ebebeb;
        text-decoration: underline;
        cursor: pointer;

        &:hover {
            color: #fff;
        }
    }
</style>
