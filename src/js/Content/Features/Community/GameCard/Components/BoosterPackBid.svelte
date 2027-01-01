<script lang="ts">
    import {L} from "@Core/Localization/Localization";
    import {__loading} from "@Strings/_strings";
    import {formatAge} from "@Content/Modules/Market/age";
    import {formatPackPrice} from "@Content/Modules/Market/packPrice";
    import OrderStatus from "@Content/Features/Community/GameCard/Components/OrderStatus.svelte";
    import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
    import type {RecentSales} from "@Content/Modules/Market/SoldCounts";
    import OtherAccountOrders from "@Content/Features/Community/GameCard/Components/OtherAccountOrders.svelte";
    import type CardBids from "@Content/Features/Community/GameCard/CardBids.svelte";
    import type GameOrders from "@Content/Features/Community/GameCard/GameOrders.svelte";
    import type {PackListing} from "@Content/Features/Community/GameCard/FCardMarketLinks";

    interface Props {
        bids: CardBids,
        orders: GameOrders|null,
        pack: Promise<PackListing|null>,
        sales: Promise<Record<string, RecentSales>>, // the ones that are saved, by market hash
        isClosed: Promise<boolean>
    }

    let { bids, orders, pack: packPromise, sales, isClosed }: Props = $props();
</script>


{#await packPromise then item}
    {#if item}
        {@const {bid: pack} = item}
        {@const forSale = pack.listing ? pack.listing.forSale : item.forSale ?? null}
        {#if forSale !== null}
            <div>
                <span>Booster packs for sale:</span>
                <span>{forSale.toLocaleString("en-US")}</span>
            </div>
        {/if}
        <div>
            <span>Highest booster pack bid:</span>
            {#if pack.bid}
                <span>{pack.bid.amount > 0 ? formatPackPrice(pack.bid.amount / 100, pack.bid.currency) : "No bids"}</span>
                {#if pack.isOld && pack.loadedAt}
                    <span>{formatAge(pack.loadedAt, bids.now)}</span>
                {/if}
            {/if}
            {#if pack.loading}
                <span>{L(__loading)}</span>
            {:else if !pack.bid || pack.isOld}
                <button type="button" class="btn_grey_grey btn_small_thin" onclick={() => bids.load(pack, true)}><span>{pack.error ? "Try again" : pack.bid ? "Show newer bid" : "Show bid"} (1 request)</span></button>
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
        {@const sold = recent[order.marketHash]}
        {@const pack = item?.bid.marketHash === order.marketHash ? item.bid : null}
        <OrderStatus {order} bid={pack?.bid ?? null} isClosed={closed} loadedAt={orders.loadedAt}
                     usual={sold?.expected ? {amount: sold.expected, currency: CurrencyManager.storeCurrency, loadedAt: sold.loadedAt} : null} />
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
</style>
