<script lang="ts">
    import type {DuplicateValue} from "@Content/Features/Community/Inventory/ManageItems/duplicateValues";
    import Price from "@Content/Modules/Currency/Price";
    import {formatAge, isOld} from "@Content/Modules/Market/age";

    let { value }: {value: DuplicateValue} = $props();

    const format = (amount: number) => new Price(amount / 100).toString();
    const count = (n: number) => n.toLocaleString("en-US");
    const {each, bid, forSale, highRatio, isPaid} = $derived(value);
    const now = $derived((void value, Date.now()));
</script>


{#if each}
    <span class="note">{each.isSure ? "" : "Up to "}{format(each.received)} each if you put it up for sale{forSale ? `, ${count(forSale)} for sale` : ""}</span>
{/if}
{#if bid}
    <span class="note">
        {format(bid.received)} each from the highest bid{bid.wanted === null ? "" : `, ${count(bid.wanted)} wanted`}{bid.isOwn ? ". It may be your own buy order." : ""}{isOld(bid.loadedAt, now) ? `, loaded ${formatAge(bid.loadedAt, now)}` : ""}
    </span>
{/if}
{#if highRatio !== null}
    <span class="high">
        {isPaid ? "People pay" : "Listed at"} {highRatio.toFixed(1)} times the middle price of its set{isPaid ? "" : ". Its past sales aren't loaded."}
    </span>
{/if}


<style>
    span {
        display: block;
        font-size: 0.9em;
        overflow-wrap: anywhere;
    }

    .note {
        color: var(--quiet, #acb2b8);
    }

    .high {
        color: var(--good, #a4d007);
    }
</style>
