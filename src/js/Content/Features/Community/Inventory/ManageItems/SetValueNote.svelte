<script lang="ts">
    import type {SetValue} from "@Content/Features/Community/Inventory/ManageItems/duplicateValues";
    import Price from "@Content/Modules/Currency/Price";
    import {formatAge, isOld} from "@Content/Modules/Market/age";
    import {formatCardsPrice} from "@Content/Modules/Market/packPrice";

    let { value }: {value: SetValue} = $props();

    const format = (amount: number) => new Price(amount / 100).toString();
    const now = $derived((void value, Date.now()));
    const unlisted = $derived(value.missing - value.missingListed);
</script>


<p>
    {#if value.missing > 0}
        <span>
            {#if value.missingListed > 0}
                {value.missingListed} missing {value.missingListed === 1 ? "card" : "cards"}: {formatCardsPrice(value.missingCost / 100, value.missingListed)}{value.hasSmartBids ? " with smart bids" : ""}{unlisted > 0 ? ` · ${unlisted} not for sale` : ""}
            {:else}
                {unlisted} missing {unlisted === 1 ? "card isn't" : "cards aren't"} for sale.
            {/if}
        </span>
    {/if}
    <span>One of each you have: {value.isSure ? "" : "up to "}{format(value.received)} after fees</span>
    {#if isOld(value.loadedAt, now)}<span>Card prices from {formatAge(value.loadedAt, now)}</span>{/if}
</p>


<style>
    p {
        margin: 0 0 8px;
        color: var(--quiet, #acb2b8);
    }

    span {
        display: block;
    }
</style>
