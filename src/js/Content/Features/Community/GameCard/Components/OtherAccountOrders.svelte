<script lang="ts">
    import Price from "@Content/Modules/Currency/Price";
    import {formatAge} from "@Content/Modules/Market/age";
    import {getAccountLabel} from "@Content/Modules/Market/CraftablePacks";
    import type {TMarketBid} from "@Content/Modules/Market/MarketBids";
    import type {OwnOrder} from "@Content/Modules/Market/OwnAccounts";
    import {formatPackPrice} from "@Content/Modules/Market/packPrice";

    interface Props {
        orders: OwnOrder[], // of the user's other accounts, as they were when each was signed in
        bid: TMarketBid|null,
        isPack?: boolean
    }

    let { orders, bid, isPack = false }: Props = $props();

    function format({price, currency}: OwnOrder): string {
        return isPack ? formatPackPrice(price / 100, currency) : new Price(price / 100, currency).toString();
    }

    function isHighest({price, currency}: OwnOrder): boolean {
        return bid !== null && bid.currency === currency && bid.amount === price;
    }
</script>


{#each orders as order (order.steamId)}
    <div class="other-account">
        {formatAge(order.loadedAt, Date.now())}, {getAccountLabel(order)} had a buy order for {order.quantity.toLocaleString("en-US")} at {format(order)}.
        {isHighest(order) ? "The highest bid may be that one." : ""}
    </div>
{/each}


<style>
    div {
        width: 100%;
        margin-top: 4px;
        padding: 0 2px;
        box-sizing: border-box;
        font-size: 12px;
        line-height: 1.3;
        text-align: left;
    }
</style>
