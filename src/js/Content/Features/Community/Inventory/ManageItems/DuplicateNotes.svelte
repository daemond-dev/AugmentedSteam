<script lang="ts">
    import type {DuplicateValue} from "@Content/Features/Community/Inventory/ManageItems/duplicateValues";
    import Price from "@Content/Modules/Currency/Price";
    import {formatAge, isOld} from "@Content/Modules/Market/age";

    let { value }: {value: DuplicateValue} = $props();

    const format = (amount: number) => new Price(amount / 100).toString();
    const count = (n: number) => n.toLocaleString("en-US");
    const {each, bid, forSale, highRatio, highAt, isPaid} = $derived(value);
    const now = $derived((void value, Date.now()));
    const getAge = (loadedAt: number|null|undefined) => typeof loadedAt === "number" && isOld(loadedAt, now) ? formatAge(loadedAt, now) : "";
    const highAge = $derived(getAge(highAt));
    const ages = $derived.by(() => {
        const [sales, price, top] = [getAge(each?.salesAt), getAge(each?.listingAt), getAge(bid?.loadedAt)];
        return [
            sales && `Sales from ${sales}`,
            ...price === top ? [price && `Price and bid from ${price}`] : [price && `Price from ${price}`, top && `Bid from ${top}`]
        ].filter(Boolean).join(" · ");
    });
</script>


{#if each}
    <span class="note">Put up for sale: {each.isSure ? "" : "up to "}{format(each.received)}{forSale ? ` · ${count(forSale)} for sale` : ""}</span>
{/if}
{#if bid}
    <span class="note">
        Sell to highest bid: {format(bid.received)}{bid.wanted === null ? "" : ` · ${count(bid.wanted)} wanted`}{bid.isOwn ? " · may be your own" : ""}
    </span>
{/if}
{#if ages}
    <span class="note">{ages}</span>
{/if}
{#if highRatio !== null}
    <span class="high">
        {isPaid ? "People pay" : "Listed at"} {highRatio.toFixed(1)} times the middle price of its set{isPaid ? "" : ", past sales not loaded"}{highAge && ` · ${highAge}`}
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
