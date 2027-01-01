<script lang="ts">
    import Price from "@Content/Modules/Currency/Price";
    import {formatAge, isOld, ListAge} from "@Content/Modules/Market/age";
    import type {TBuyOrder} from "@Content/Modules/Market/BuyOrders";
    import type {TMarketBid} from "@Content/Modules/Market/MarketBids";
    import checkOrder, {isPackHash} from "@Content/Modules/Market/orderCheck";
    import {formatPackPrice} from "@Content/Modules/Market/packPrice";

    interface Props {
        order: TBuyOrder,
        bid: TMarketBid|null,
        isClosed: boolean,
        loadedAt?: number|null, // of the list of orders, when it can be old
        isOwned?: boolean,
        usual?: {amount: number, currency: string, loadedAt?: number}|null // what people paid for a pack
    }

    let { order, bid, isClosed, loadedAt = null, isOwned = false, usual = null }: Props = $props();

    const check = $derived(checkOrder(order, {isClosed, bid, usual}));

    function format(amount: number): string {
        return isPackHash(order.marketHash)
            ? formatPackPrice(amount / 100, order.currency)
            : new Price(amount / 100, order.currency).toString();
    }
</script>


{#if check.isClosed}
    <div class="order-status">This order can't be filled anymore.</div>
    {#if loadedAt && isOld(loadedAt, Date.now())}
        <div class="order-status">Your buy orders were loaded {formatAge(loadedAt, Date.now())}.</div>
    {/if}
{/if}
{#if isOwned}
    <div class="order-status">You already have this card.</div>
{/if}
{#if check.outbid !== null}
    <div class="order-status">Outbid by {format(check.outbid)}</div>
{/if}
{#if check.loss}
    <div class="order-status">
        People usually pay {format(check.loss.usual)}.
        {check.loss.amount > 0 ? `Selling at that loses ${format(check.loss.amount)} after fees.` : "Selling at that earns nothing after fees."}
        {isOld(check.loss.loadedAt, Date.now(), ListAge) ? `Sales loaded ${formatAge(check.loss.loadedAt!, Date.now())}.` : ""}
    </div>
{/if}


<style>
    div {
        width: 100%;
        margin-top: 2px;
        padding: 0 2px;
        box-sizing: border-box;
        color: #ffb38a;
        font-size: 12px;
        line-height: 1.3;
        text-align: left;
    }
</style>
