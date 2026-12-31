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
    One of each of your {value.cards} {value.cards === 1 ? "card" : "cards"} brings {value.isSure ? "" : "up to "}{format(value.received)} after fees.
    {#if value.missing === 0}
        No cards are missing for the badge.
    {:else}
        {#if value.missingListed > 0}
            The {value.missingListed === 1 ? "missing card costs" : `${value.missingListed} missing cards cost`} {formatCardsPrice(value.missingCost / 100, value.missingListed)}.
        {/if}
        {#if unlisted > 0}
            {unlisted} missing {unlisted === 1 ? "card isn't" : "cards aren't"} for sale.
        {/if}
    {/if}
    {#if isOld(value.loadedAt, now)}Card prices loaded {formatAge(value.loadedAt, now)}.{/if}
</p>


<style>
    p {
        margin: 0 0 8px;
        color: var(--quiet, #acb2b8);
    }
</style>
