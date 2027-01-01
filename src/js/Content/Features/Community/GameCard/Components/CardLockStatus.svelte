<script lang="ts">
    import type CardLocks from "@Content/Features/Community/GameCard/CardLocks.svelte";
    import type {CardLock, CardStatus, PageCard} from "@Content/Features/Community/GameCard/CardLocks.svelte";

    interface Props {
        locks: CardLocks,
        card: PageCard
    }

    let { locks, card }: Props = $props();

    const status = $derived(locks.getStatus(card));
    const now = Date.now();

    /** The page can have fewer copies than the saved items, and nobody knows which ones are left */
    function getCopies({copies}: CardLock, {locked, possible, isUnsure}: CardStatus): string {
        const count = copies.toLocaleString("en-US");
        if (!isUnsure || locked === possible) {
            return `${count} trade locked`;
        }
        return locked > 0 ? `${locked.toLocaleString("en-US")} to ${count} trade locked` : `${count} may be trade locked`;
    }

    function getUntil({until, isBought}: CardLock): string {
        if (until === null) {
            return isBought ? "" : ", date not known";
        }
        return isBought ? until > now ? " until about " : ", about to end" : " until ";
    }

    function format(time: number): string {
        const isThisYear = new Date(time).getFullYear() === new Date().getFullYear();
        return new Date(time).toLocaleDateString("en-US", {month: "short", day: "numeric", ...(isThisYear ? {} : {year: "numeric"})});
    }
</script>


{#if status}
    {#each status.locks as lock (`${lock.until}${lock.isBought}`)}
        {@const {until} = lock}
        <div class="as-lock">{getCopies(lock, status)}{getUntil(lock)}{#if until !== null && (!lock.isBought || until > now)}<span>{format(until)}</span>{status.isLatest ? " at the latest" : ""}{/if}</div>
    {/each}
    {#if status.unchecked > 0 && locks.summary}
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

    span {
        white-space: nowrap;
    }

    .as-lock {
        color: #ffb38a;
    }
</style>
