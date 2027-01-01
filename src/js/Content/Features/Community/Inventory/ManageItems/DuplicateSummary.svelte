<script lang="ts">
    import {getTotals, type DuplicateValue} from "@Content/Features/Community/Inventory/ManageItems/duplicateValues";
    import Price from "@Content/Modules/Currency/Price";

    type Extra = Array<[string, number]>; // market hashes, and how many copies can be selected

    interface Props {
        values: ReadonlyMap<string, DuplicateValue>, // empty when the fees aren't known
        extraAfterOne: Extra,
        extraAfterBadge: Extra,
        canLoad?: boolean, // the page has its own button for prices
        onselect: (extra: Extra) => void
    }

    let { values, extraAfterOne, extraAfterBadge, canLoad = false, onselect }: Props = $props();

    const count = (n: number) => n.toLocaleString("en-US");
    const totals = $derived(getTotals(values.values()));
    const choices = $derived([
        {label: "All but one of each item", extra: extraAfterOne, note: getNote(totals.afterOne, totals.unpricedOne)},
        {label: "Cards your badges don't need", extra: extraAfterBadge, note: getNote(totals.pricedBadge > 0 ? totals.afterBadge! : 0, totals.unpricedBadge)}
    ].map(choice => ({...choice, copies: sumCopies(choice.extra)})).filter(({copies}) => copies > 0));

    function format(amount: number): string {
        return new Price(amount / 100).toString();
    }

    function getNote(amount: number, unpriced: number): string {
        return [
            amount > 0 ? `${totals.isSure ? "" : "Up to "}${format(amount)} after fees` : "",
            unpriced === 0 ? "" : amount > 0 ? `${count(unpriced)} without a price` : "No prices"
        ].filter(Boolean).join(" · ");
    }

    function sumCopies(extra: Extra): number {
        return extra.reduce((sum, [, copies]) => sum + copies, 0);
    }
</script>


{#if choices.length > 0}<h3>Extra copies</h3>{/if}
{#each choices as {label, extra, note, copies} (label)}
    <div class="choice">
        <div>
            {label}
            {#if note}<span>{note}</span>{/if}
        </div>
        <button type="button" class="btn_grey_grey btn_medium" aria-label="Select {count(copies)}, {label}" onclick={() => onselect(extra)}>
            <span>Select {count(copies)}</span>
        </button>
    </div>
{/each}
{#if totals.needsPrice > 0 && !canLoad}
    <p>{count(totals.needsPrice)} {totals.needsPrice === 1 ? "item has" : "items have"} no price yet. Load prices on the Value tab.</p>
{/if}


<style>
    h3 {
        margin: 0 0 4px;
        color: var(--text, #ffffff);
        font-size: 1.1em;
        font-weight: 500;
    }

    .choice {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px 16px;
        max-width: 480px;
        padding: 8px 0;
        border-top: 1px solid var(--line, #32363f);
        color: var(--text, #ffffff);
    }

    .choice > div {
        min-width: 0;
    }

    .choice div > span {
        display: block;
        color: var(--quiet, #acb2b8);
    }

    .choice button {
        flex: none;
    }

    p {
        margin: 8px 0;
    }
</style>
