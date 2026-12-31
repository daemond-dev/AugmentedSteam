<script lang="ts">
    import {L} from "@Core/Localization/Localization";
    import {__loading} from "@Strings/_strings";
    import {formatPackPrice} from "@Content/Modules/Market/packPrice";
    import OrderStatus from "@Content/Features/Community/GameCard/Components/OrderStatus.svelte";
    import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
    import type {RecentSales} from "@Content/Modules/Market/SoldCounts";
    import OtherAccountOrders from "@Content/Features/Community/GameCard/Components/OtherAccountOrders.svelte";
    import type CardBids from "@Content/Features/Community/GameCard/CardBids.svelte";
    import type GameOrders from "@Content/Features/Community/GameCard/GameOrders.svelte";
    import type {CardBid} from "@Content/Features/Community/GameCard/CardBids.svelte";

    interface Props {
        bids: CardBids,
        orders: GameOrders|null,
        pack: Promise<{bid: CardBid, forSale?: number}|null>,
        sales: Promise<Record<string, RecentSales>>, // the ones that are saved, by market hash
        isClosed: Promise<boolean>
    }

    let { bids, orders, pack: packPromise, sales, isClosed }: Props = $props();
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
        {#if orders}
            <OtherAccountOrders orders={orders.getOthers(pack.marketHash)} bid={pack.bid} isPack />
        {/if}
    {/if}
{/await}
{#if orders?.pack}
    {@const {quantity, price, currency} = orders.pack}
    <div class="order">
        <span>Your booster pack buy order:</span>
        <span>{quantity.toLocaleString("en-US")} at {formatPackPrice(price / 100, currency)}</span>
    </div>
    {@const {pack: order} = orders}
    {#await Promise.all([packPromise, sales, isClosed]) then [item, recent, closed]}
        {@const expected = recent[order.marketHash]?.expected}
        <OrderStatus {order} bid={item?.bid.marketHash === order.marketHash ? item.bid.bid : null} isClosed={closed} loadedAt={orders.loadedAt}
                     usual={expected ? {amount: expected, currency: CurrencyManager.storeCurrency} : null} />
    {/await}
{/if}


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

    .order {
        color: #a4d007;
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
