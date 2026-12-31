<script lang="ts">
    import {formatAge} from "@Content/Modules/Market/age";

    interface Props {
        buy: string, // one step over the highest bid
        sell: string|null, // null when too few were sold to say what people pay
        listing: string|null, // the lowest one
        profit: {text: string, isPositive: boolean}|null,
        spread: string|null, // the same against the lowest listing, only when there's no price from sales
        count: number, // sold in 30 days
        longCount: number, // sold in 90 days
        perDay: number,
        forSale: number|null, // these two are at any price
        wanted: number|null,
        own: {copies: number, loadedAt: number}|null // what the user had for sale
    }

    let { buy, sell, listing, profit, spread, count, longCount, perDay, forSale, wanted, own }: Props = $props();

    let node = $state() as HTMLElement;

    export function isConnected(): boolean {
        return node?.isConnected ?? true; // not set until the first render
    }

    function getDays(copies: number): string {
        const days = copies / perDay;
        return days < 1 ? "under a day" : days < 1.5 ? "about 1 day" : `about ${Math.round(days).toLocaleString("en-US")} days`;
    }
</script>


<div class="as-flip" bind:this={node}>
    {#if profit}
        <div title="What you receive after fees, minus the bid. The sale is counted at what people usually paid, or at the lowest listing when that's lower.">
            Buy at a bid of {buy} and sell at {sell}: <span class:profit={profit.isPositive}>{profit.text}</span> after fees
        </div>
        <div>Steam doesn't let you sell it again for 7 days.</div>
    {:else}
        <div>
            Only {longCount} sold in 90 days, too few to say what people pay.
            {#if spread}
                The lowest listing is {listing}. After fees that's {spread} compared to a bid of {buy}.
            {/if}
        </div>
    {/if}
    {#if count > 0}
        <div>{count.toLocaleString("en-US")} sold in 30 days</div>
        {#if forSale !== null && forSale > 0}
            <div title="At any price. A new listing at the lowest price sells after the ones that are there.">{forSale.toLocaleString("en-US")} for sale, enough for {getDays(forSale)}</div>
        {/if}
        {#if wanted !== null && wanted > 0}
            <div title="At any price. A bid over the highest one is filled before these.">{wanted.toLocaleString("en-US")} wanted, as many as sell in {getDays(wanted)}</div>
        {/if}
    {:else}
        <div>None sold in 30 days</div>
    {/if}
    {#if own}
        <div>You had {own.copies.toLocaleString("en-US")} for sale when your items were loaded, {formatAge(own.loadedAt, Date.now())}</div>
    {/if}
</div>


<style>
    .as-flip {
        font-size: var(--text-size-4);
        margin-top: 8px;
        display: flex;
        flex-direction: column;
        justify-content: flex-end;
    }

    .profit {
        color: #a4d007;
    }
</style>
