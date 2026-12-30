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
        <button type="button" title="Sends Steam one request." onclick={() => orders.load()}>Try again</button>
    </div>
{/if}


<style>
    div {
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
    }
</style>
