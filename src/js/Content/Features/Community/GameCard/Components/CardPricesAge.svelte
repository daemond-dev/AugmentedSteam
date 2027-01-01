<script lang="ts">
    import type CardBids from "@Content/Features/Community/GameCard/CardBids.svelte";
    import type SetPrices from "@Content/Features/Community/GameCard/SetPrices.svelte";
    import {formatAge, isOld} from "@Content/Modules/Market/age";

    interface Props {
        prices: SetPrices,
        bids: CardBids // knows when the page was last looked at
    }

    let { prices, bids }: Props = $props();

    const isPriceOld = $derived(isOld(prices.loadedAt, bids.now));
    const age = $derived(prices.loadedAt === null || bids.now - prices.loadedAt < 60_000 ? "just now" : formatAge(prices.loadedAt, bids.now));
</script>


{#if prices.loadedAt !== null && (isPriceOld || prices.wasRenewed)}
    {#await Promise.all([prices.view.assets, prices.view.isClosed]) then [assets, isClosed]}
        {#if assets && (assets.length > 0 || !isClosed)}<!-- a closed market has no prices to load -->
            <div class="as-prices-age">
                {#if assets.length > 0 || !isPriceOld}<!-- MarketNote says when nothing was for sale -->
                    <span>Card prices loaded {age}.</span>
                {/if}
                {#if isPriceOld}
                    <button type="button" class="btn_grey_grey btn_small_thin" disabled={prices.isLoading} onclick={() => prices.load()}>
                        <span>{prices.isLoading ? "Loading…" : "Show newer prices (1 request)"}</span>
                    </button>
                {/if}
                {#if prices.error}
                    <span role="alert">{prices.error}</span>
                {/if}
            </div>
        {/if}
    {/await}
{/if}


<style>
    div {
        display: flex;
        flex-wrap: wrap;
        align-items: baseline;
        gap: 4px 8px;
        clear: both;
        margin: 6px 12px 0;
        font-size: 12px;
    }

    button {
        white-space: nowrap;

        &:disabled {
            cursor: wait;
        }
    }
</style>
