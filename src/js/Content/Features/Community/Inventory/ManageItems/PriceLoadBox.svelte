<script lang="ts">
    import type {InventoryItem} from "@Background/Modules/Inventory/_types";
    import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
    import {SackHash} from "@Content/Modules/Market/sackHash";
    import ItemPrices, {type ItemPriceMap} from "@Content/Modules/Market/ItemPrices";
    import type PriceLoad from "@Content/Features/Community/Inventory/ManageItems/priceLoad.svelte";

    interface Props {
        priceLoad: PriceLoad,
        unpriced: InventoryItem[], // the ones on this tab without a current price
        prices: ItemPriceMap,
        setSizes: Map<number, number>,
        needsSack?: boolean // the gem price is missing too
    }

    let {priceLoad, unpriced, prices, setSizes, needsSack = false}: Props = $props();

    const follower = $derived(priceLoad.follower);
    const hasSack = $derived(unpriced.some(({hash}) => hash === SackHash));
    // One more for the currency in the app, which is known once there are prices
    const requests = $derived(unpriced.length === 0 && !needsSack
        ? 0
        : ItemPrices.estimateRequests(unpriced, setSizes) + Number(needsSack && !hasSack) + Number((void prices, CurrencyManager.storeCurrency === "")));
    const text = $derived([
        unpriced.length > 0 ? `${unpriced.length.toLocaleString("en-US")} ${unpriced.length === 1 ? "item has" : "items have"} no current price.` : "",
        needsSack && !hasSack ? "The gem price isn't loaded." : ""
    ].filter(Boolean).join(" "));

    function toggle(): void {
        if (follower.isLoading) {
            follower.stop();
        } else {
            priceLoad.start(() => unpriced, setSizes, needsSack);
        }
    }
</script>


{#if requests > 0 || follower.isLoading || priceLoad.message}
    <div class="load" {@attach follower.control}>
        <p role="status">{follower.progress ?? text}</p>
        <button type="button" class="btn_medium {follower.isLoading ? "btn_grey_grey" : "btn_darkblue_white_innerfade"}" onclick={toggle}><span>{follower.isLoading ? "Stop" : `Load prices (about ${requests} ${requests === 1 ? "request" : "requests"})`}</span></button>
        {#if priceLoad.message}<p class="error" role="alert">{priceLoad.message}</p>{/if}
    </div>
{/if}


<style>
    .load {
        display: grid;
        justify-items: start;
        gap: 8px;
        margin: 12px 0;
    }

    p {
        margin: 0;
    }
</style>
