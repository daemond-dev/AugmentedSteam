<script lang="ts">
    import {canSelect} from "@Content/Features/Community/Inventory/ManageItems/bulk";
    import getOldest from "@Content/Features/Community/Inventory/ManageItems/oldest";
    import Price from "@Content/Modules/Currency/Price";
    import {formatAge, isOld} from "@Content/Modules/Market/age";
    import {formatPackPrice} from "@Content/Modules/Market/packPrice";
    import {ItemType, type InventoryItem} from "@Background/Modules/Inventory/_types";

    interface Props {
        item: InventoryItem,
        copies: number,
        price: number|null|undefined, // null when none are for sale, undefined when it isn't loaded
        priceAt: number|null, // when it was loaded, null when it's current
        isWorthMoreAsGems: boolean,
        isWorthMoreOpened: boolean, // a booster pack
        openedAt: number|null, // when the oldest number for that was loaded
        showGame: boolean,
        isSelected: boolean,
        onselect: (copies: number) => void
    }

    let { item, copies, price, priceAt, isWorthMoreAsGems, isWorthMoreOpened, openedAt, showGame, isSelected, onselect }: Props = $props();

    const isMarketable = $derived(item.assets.some(asset => asset.isMarketable));
    const now = $derived((void [priceAt, openedAt], Date.now()));
    const oldest = $derived(getOldest([price ? priceAt : null, isWorthMoreOpened ? openedAt : null]));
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
        <span class="details price">{item.type === ItemType.BoosterPack ? formatPackPrice(price) : new Price(price).toString()}</span>
    {/if}
    {#if isWorthMoreAsGems}
        <span class="gems">Worth more as gems</span>
    {/if}
    {#if isWorthMoreOpened}
        <span class="gems">Worth more opened</span>
    {/if}
    {#if oldest !== null && isOld(oldest, now)}<span class="details">{formatAge(oldest, now)}</span>{/if}
{/snippet}

<div class="frame">
{#if canSelect(item)}
    <input type="checkbox" checked={isSelected} aria-label="Select {item.name}, {copies} {copies === 1 ? "copy" : "copies"}"
           onchange={e => onselect(e.currentTarget.checked ? copies : 0)}>
{/if}
{#if isMarketable}
    <a class="tile" href="https://steamcommunity.com/market/listings/753/{encodeURIComponent(item.hash)}" target="_blank" title="{item.name}, {item.game}">
        {@render content()}
    </a>
{:else}
    <div class="tile" title="{item.name}, {item.game}. Can't be sold on the market.">
        {@render content()}
    </div>
{/if}
</div>


<style>
    .frame {
        position: relative;
        min-width: 0;
    }

    input {
        position: absolute;
        top: 4px;
        left: 4px;
        z-index: 1;
        width: 18px;
        height: 18px;
        margin: 0;
        cursor: pointer;
    }

    .tile {
        display: flex;
        flex-direction: column;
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

    .price {
        white-space: normal; /* with the price per card it can be wider than the tile */
    }

    .details {
        color: #acb2b8;
    }

    .gems {
        color: #a4d007;
    }
</style>
