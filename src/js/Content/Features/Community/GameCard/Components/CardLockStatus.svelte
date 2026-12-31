<script lang="ts">
    import type CardLocks from "@Content/Features/Community/GameCard/CardLocks.svelte";
    import type {PageCard} from "@Content/Features/Community/GameCard/CardLocks.svelte";

    interface Props {
        locks: CardLocks,
        card: PageCard
    }

    let { locks, card }: Props = $props();

    const status = $derived(locks.getStatus(card));

    function format(time: number): string {
        const isThisYear = new Date(time).getFullYear() === new Date().getFullYear();
        return new Date(time).toLocaleDateString("en-US", {month: "short", day: "numeric", ...(isThisYear ? {} : {year: "numeric"})});
    }
</script>


{#if status}
    {#each status.locks as {until, copies} (until)}
        <div class="as-lock">{copies.toLocaleString("en-US")} trade locked{until === null ? ", date not known" : ` until ${format(until)}`}</div>
    {/each}
    {#if status.gone}
        <div class="as-lock">{status.gone.locked.toLocaleString("en-US")} of {status.gone.saved.toLocaleString("en-US")} were trade locked when your items were loaded.</div>
    {/if}
    {#if status.unchecked > 0}
        <div class="as-unchecked">{status.unchecked.toLocaleString("en-US")} not checked{status.listed > 0 ? `. You had ${status.listed.toLocaleString("en-US")} listed for sale.` : ""}</div>
    {/if}
{/if}


<style>
    div {
        width: 100%;
        margin-top: 2px;
        padding: 0 2px;
        box-sizing: border-box;
        font-size: 12px;
        line-height: 1.3;
        text-align: left;
    }

    .as-lock {
        color: #ffb38a;
    }
</style>
