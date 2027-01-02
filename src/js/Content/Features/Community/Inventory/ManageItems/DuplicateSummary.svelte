<script lang="ts">
    import {getTotals, type DuplicateValue} from "@Content/Features/Community/Inventory/ManageItems/duplicateValues";
    import type BadgeLevelsLoad from "@Content/Modules/Community/BadgeLevelsLoad.svelte";
    import Price from "@Content/Modules/Currency/Price";
    import {formatAge, isOld} from "@Content/Modules/Market/age";

    type Extra = Array<[string, number]>; // market hashes, and how many copies can be selected

    interface Props {
        values: ReadonlyMap<string, DuplicateValue>, // empty when the fees aren't known
        extraAfterOne: Extra,
        extraAfterBadge: Extra,
        unknownGames: number, // without a badge level
        levelsLoad: BadgeLevelsLoad,
        onselect: (extra: Extra) => void
    }

    let { values, extraAfterOne, extraAfterBadge, unknownGames, levelsLoad, onselect }: Props = $props();

    const count = (n: number) => n.toLocaleString("en-US");
    const totals = $derived(getTotals(values.values()));
    const now = $derived((void values, Date.now()));
    const choices = $derived([
        {label: "All but one of each item", extra: extraAfterOne, note: getNote(totals.afterOne, totals.unpricedOne), age: getAge(totals.afterOne, totals.oldestOne), needsLevels: false},
        {label: "Cards your badges don't need", extra: extraAfterBadge, note: getNote(totals.pricedBadge > 0 ? totals.afterBadge! : 0, totals.unpricedBadge), age: getAge(totals.pricedBadge, totals.oldestBadge), needsLevels: unknownGames > 0 || levelsLoad.isLoading || levelsLoad.error !== null}
    ].map(choice => ({...choice, copies: sumCopies(choice.extra)})).filter(({copies, needsLevels}) => copies > 0 || needsLevels));

    // The same age for both is said once, under them
    const sharedAge = $derived(choices.filter(({copies}) => copies > 0).length > 1 && choices.every(({age}) => age === choices[0]!.age) ? choices[0]!.age : "");

    function getAge(amount: number, loadedAt: number|null): string {
        return amount > 0 && loadedAt !== null && isOld(loadedAt, now) ? formatAge(loadedAt, now) : "";
    }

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
{#each choices as {label, extra, note, age, copies, needsLevels} (label)}
    <div class="choice">
        <div>
            {label}
            {#if note && copies > 0}<span>{note}{age && !sharedAge ? ` · oldest price from ${age}` : ""}</span>{/if}
            {#if needsLevels}
                <span role="status">{levelsLoad.progress ?? `Badge level unknown for ${count(unknownGames)} ${unknownGames === 1 ? "game" : "games"}`}</span>
                {#if levelsLoad.error}<span class="error" role="alert">{levelsLoad.error}</span>{/if}
                <button type="button" class="levels btn_grey_grey btn_medium" onclick={() => levelsLoad.isLoading ? levelsLoad.stop() : levelsLoad.start()}>
                    <span>{levelsLoad.isLoading ? "Stop" : "Load badge levels (1 request per page)"}</span>
                </button>
            {/if}
        </div>
        {#if copies > 0}
            <button type="button" class="btn_grey_grey btn_medium" aria-label="Select {count(copies)}, {label}" onclick={() => onselect(extra)}>
                <span>Select {count(copies)}</span>
            </button>
        {/if}
    </div>
{/each}
{#if sharedAge}
    <p>Oldest price from {sharedAge}.</p>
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

    .levels {
        margin-top: 8px;
    }

    .choice div > .error {
        color: var(--bad, #ffb3b3);
    }

    p {
        margin: 8px 0;
    }
</style>
