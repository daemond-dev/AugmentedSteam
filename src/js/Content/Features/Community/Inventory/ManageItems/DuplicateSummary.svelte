<script lang="ts">
    import {getTotals, type DuplicateValue} from "@Content/Features/Community/Inventory/ManageItems/duplicateValues";
    import Price from "@Content/Modules/Currency/Price";

    let { values }: {values: ReadonlyMap<string, DuplicateValue>} = $props();

    const format = (amount: number) => new Price(amount / 100).toString();
    const totals = $derived(getTotals(values.values()));
</script>


{#if totals.afterOne > 0 || totals.afterBadge}
    <p>
        Extra copies after fees{totals.isSure ? "" : ", often less"}<br>
        Keep 1: {totals.isSure ? "" : "up to "}<strong>{format(totals.afterOne)}</strong>
        {#if totals.afterBadge !== null}
            <br>Keep for badge: {totals.isSure ? "" : "up to "}<strong>{format(totals.afterBadge)}</strong>{#if totals.withoutBadge > 0}, {totals.withoutBadge.toLocaleString("en-US")} {totals.withoutBadge === 1 ? "item" : "items"} not counted{/if}
        {/if}
    </p>
{/if}
{#if totals.bidCopies > 0}
    <p>Highest saved bids: <strong>{format(totals.bids)}</strong> for {totals.bidCopies.toLocaleString("en-US")} {totals.bidCopies === 1 ? "copy" : "copies"}</p>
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
