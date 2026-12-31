<script lang="ts">
    import {formatAge} from "@Content/Modules/Market/age";

    interface Props {
        buy: string|null, // one step over the highest bid, or that bid when it can be the user's own. Null when there are no bids.
        bid: string|null, // the highest one
        isOwnBid: boolean,
        usual: string|null, // what people pay
        sell: string|null, // null when it isn't known what people pay
        listing: string|null, // the lowest one
        profit: {text: string, isPositive: boolean}|null,
        count: number, // sold in 30 days
        longCount: number, // sold in 90 days
        isTooFew: boolean,
        perDay: number,
        forSale: number|null, // these two are at any price
        wanted: number|null,
        own: {copies: number, loadedAt: number}|null // what the user had for sale
    }

    let { buy, bid, isOwnBid, usual, sell, listing, profit, count, longCount, isTooFew, perDay, forSale, wanted, own }: Props = $props();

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
            {#if usual}
                People usually pay {usual}.
            {:else if isTooFew}
                Only {longCount} sold in 90 days, too few to say what people pay.
            {:else}
                Couldn't read the sale prices. Reload this page to try again.
            {/if}
            {#if !usual && listing}
                The lowest listing is {listing}.
            {/if}
            {#if !bid}
                Nobody has a buy order for this item.
            {:else if !usual}
                The highest bid is {bid}.
            {/if}
        </div>
    {/if}
    {#if isOwnBid}
        <div>The highest bid may be from one of your accounts.</div>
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
