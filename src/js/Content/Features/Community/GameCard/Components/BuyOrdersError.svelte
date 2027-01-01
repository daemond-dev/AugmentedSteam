<script lang="ts">
    import type GameOrders from "@Content/Features/Community/GameCard/GameOrders.svelte";

    interface Props {
        orders: GameOrders
    }

    let { orders }: Props = $props();
</script>


{#if orders.error}
    <div role="alert">
        Couldn't load your buy orders. {orders.error}
        <button type="button" class="btn_grey_grey btn_small_thin" onclick={() => orders.load()}><span>Try again (1 request)</span></button>
    </div>
{/if}


<style>
    div {
        width: 100%;
        margin-top: 8px;
        font-size: 12px;
    }
</style>
