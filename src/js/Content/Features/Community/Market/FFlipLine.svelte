<script lang="ts">
    import {formatAge} from "@Content/Modules/Market/age";

    interface FlipLine {
        buy: string|null, // one step over the highest bid, or that bid when it can be the user's own. Null when there are no bids.
        bid: string|null, // the highest one
        isOwnBid: boolean,
        usual: string|null, // what people pay
        sell: string|null, // null when it isn't known what people pay
        listing: string|null, // the lowest one
        profit: {text: string, isPositive: boolean, isZero: boolean}|null,
        count: number, // sold in 30 days
        longCount: number, // sold in 90 days
        isTooFew: boolean,
        perDay: number,
        oldSalesAt: number|null, // when the sales were loaded, only when that was over a day ago
        forSale: number|null, // these two are at any price
        wanted: number|null,
        own: {copies: number, loadedAt: number}|null // what the user had for sale
    }

    interface Props {
        line: FlipLine
    }

    let { line }: Props = $props();

    let newer: FlipLine|null = $state.raw(null); // what came after it was mounted
    const { buy, bid, isOwnBid, usual, sell, listing, profit, count, longCount, isTooFew, perDay, oldSalesAt, forSale, wanted, own } = $derived(newer ?? line);

    export function update(next: FlipLine): void {
        newer = next;
    }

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
        <div>Bid {buy}, sell at {sell}, {sell === usual ? "the usual price" : "the lowest listing"}</div>
        <div>
            {#if profit.isZero}
                No profit after fees
            {:else}
                <strong class:profit={profit.isPositive}>{profit.text}</strong> {profit.isPositive ? "profit" : "loss"} after fees
            {/if}
        </div>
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
                No buy orders for this item.
            {:else if !usual}
                The highest bid is {bid}.
            {/if}
        </div>
    {/if}
    {#if isOwnBid}
        <div>The highest bid may be from one of your accounts.</div>
    {/if}
    {#if count > 0}
        <div>Sold in 30 days: {count.toLocaleString("en-US")}</div>
        {#if forSale !== null && forSale > 0}
            <div>For sale: {forSale.toLocaleString("en-US")}, {getDays(forSale)} of sales</div>
        {/if}
        {#if wanted !== null && wanted > 0}
            <div>Wanted: {wanted.toLocaleString("en-US")}, {getDays(wanted)} of sales</div>
        {/if}
    {:else}
        <div>None sold in 30 days</div>
    {/if}
    {#if oldSalesAt !== null}
        <div>Sales loaded {formatAge(oldSalesAt, Date.now())}</div>
    {/if}
    {#if own}
        <div>You had {own.copies.toLocaleString("en-US")} for sale {formatAge(own.loadedAt, Date.now())}</div>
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

    strong {
        font-weight: 700;
    }

    .profit {
        color: #a4d007;
    }
</style>
