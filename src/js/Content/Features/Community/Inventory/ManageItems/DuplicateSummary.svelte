<script lang="ts">
    import {getTotals, type DuplicateValue} from "@Content/Features/Community/Inventory/ManageItems/duplicateValues";
    import Price from "@Content/Modules/Currency/Price";

    let { values }: {values: ReadonlyMap<string, DuplicateValue>} = $props();

    const format = (amount: number) => new Price(amount / 100).toString();
    const totals = $derived(getTotals(values.values()));
</script>


{#if totals.afterOne > 0 || totals.afterBadge > 0}
    <p>
        After fees, all extra copies after 1 bring {totals.isSure ? "" : "up to "}<strong>{format(totals.afterOne)}</strong>
        and the ones after badge {totals.isSure ? "" : "up to "}<strong>{format(totals.afterBadge)}</strong>.
        {#if !totals.isSure}
            "Up to" means that only the lowest listing is known. Items often sell for less.
        {/if}
    </p>
{/if}
{#if totals.bidCopies > 0}
    <p>The highest saved bids bring <strong>{format(totals.bids)}</strong> for {totals.bidCopies.toLocaleString("en-US")} of the extra copies after 1.</p>
{/if}
{#if totals.needsPrice > 0}
    <p>{totals.needsPrice.toLocaleString("en-US")} {totals.needsPrice === 1 ? "item has" : "items have"} no price yet. Load prices on the Value tab.</p>
{/if}


<style>
    p {
        margin: 8px 0;
    }

    strong {
        color: var(--text, #ffffff);
    }
</style>
