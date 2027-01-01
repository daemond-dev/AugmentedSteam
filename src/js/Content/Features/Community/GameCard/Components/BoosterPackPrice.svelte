<script lang="ts">
    import {onMount} from "svelte";
    import {formatPackPrice} from "@Content/Modules/Market/packPrice";
    import type {PackListing} from "@Content/Features/Community/GameCard/FCardMarketLinks";

    interface Props {
        pack: Promise<PackListing|null>
    }

    let { pack: packPromise }: Props = $props();

    let pack: PackListing|null = $state.raw(null);
    const price = $derived.by(() => pack?.bid.listing ? (pack.bid.listing.price ?? 0) / 100 : pack?.price ?? 0);

    onMount(async () => {
        pack = await packPromise;
    });
</script>


{#if pack && price > 0}
    <a class="btn_green_white_innerfade btn_medium"
       href="https://steamcommunity.com/market/listings/753/{encodeURIComponent(pack.bid.marketHash)}"
       target="_blank">
        <span>Buy Booster Pack ({formatPackPrice(price)})</span>
    </a>
{/if}


<style>
    a {
        margin-left: 6px;
    }
</style>
