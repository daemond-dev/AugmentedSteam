<script lang="ts">
    import Price from "@Content/Modules/Currency/Price";
    import type {InventoryItem} from "@Background/Modules/Inventory/_types";

    interface Props {
        item: InventoryItem,
        copies: number,
        price: number|null|undefined, // null when none are for sale, undefined when it isn't loaded
        showGame: boolean
    }

    let { item, copies, price, showGame }: Props = $props();

    const isMarketable = $derived(item.assets.some(asset => asset.isMarketable));
</script>


{#snippet content()}
    <span class="image">
        <img src="https://community.fastly.steamstatic.com/economy/image/{item.icon}/96fx96f" alt="" loading="lazy">
        {#if copies > 1}
            <span class="copies" title="{copies} copies">×{copies.toLocaleString("en-US")}</span>
        {/if}
    </span>
    <span class="name">{item.name}</span>
    <span class="details">{showGame ? item.game : item.typeName}</span>
    {#if price}
        <span class="details">{new Price(price).toString()}</span>
    {/if}
{/snippet}

{#if isMarketable}
    <a class="tile" href="https://steamcommunity.com/market/listings/753/{encodeURIComponent(item.hash)}" target="_blank" title="{item.name}, {item.game}">
        {@render content()}
    </a>
{:else}
    <div class="tile" title="{item.name}, {item.game}. Can't be sold on the market.">
        {@render content()}
    </div>
{/if}


<style>
    .tile {
        display: flex;
        flex-direction: column;
        min-width: 0;
        padding: 6px;
        background: #1b1d22;
        color: #dfe3e6;
        text-decoration: none;
        font-size: 12px;
    }

    a.tile:hover {
        background: #32363f;
    }

    .image {
        position: relative;
        height: 96px;
        margin-bottom: 6px;
        text-align: center;
    }

    img {
        max-width: 100%;
        max-height: 96px;
    }

    .copies {
        position: absolute;
        top: 0;
        right: 0;
        padding: 1px 5px;
        background: #000000;
        color: #ffffff;
        font-weight: bold;
    }

    .name, .details {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    .details {
        color: #acb2b8;
    }
</style>
