<script lang="ts">
    import {onMount} from "svelte";
    import Price from "@Content/Modules/Currency/Price";
    import type {TMarketSearchAsset} from "@Content/Features/Community/GameCard/FCardMarketLinks";

    interface Props {
        assets: Promise<TMarketSearchAsset[]|null>
    }

    let { assets }: Props = $props();

    const CardsPerBooster = 3;

    let price: Price|null = $state(null);
    let uriPath: string|null = $state(null);

    onMount(async () => {
        // Asset names and types are localized, the market hash is always in English
        const booster = (await assets)?.find(asset => asset.strHash.endsWith(" Booster Pack"));
        if (booster) {
            price = Price.parseFromString(booster.strMinSellSubtotal);
            uriPath = encodeURIComponent(booster.strHash);
        }
    });
</script>


{#if uriPath && price && price.value > 0}
    <a class="btn_green_white_innerfade btn_medium"
       href="https://steamcommunity.com/market/listings/753/{uriPath}"
       target="_blank">
        <span>Buy Booster Pack ({price.toString()} · {new Price(price.value / CardsPerBooster).toString()}/card)</span>
    </a>
{/if}


<style>
    a {
        margin-left: 6px;
    }
</style>
