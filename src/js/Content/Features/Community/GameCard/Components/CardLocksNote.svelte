<script lang="ts">
    import {getLoadItemsText} from "@Content/Modules/Community/itemsLoad";
    import {formatAge} from "@Content/Modules/Market/age";
    import type CardLocks from "@Content/Features/Community/GameCard/CardLocks.svelte";

    interface Props {
        locks: CardLocks
    }

    let { locks }: Props = $props();

    const totals = $derived(locks.totals);
    // Items loaded later can have copies this page doesn't count yet, or miss ones it still counts. Loading them again changes nothing.
    const isPageOlder = $derived((locks.summary?.loadedAt ?? 0) > performance.timeOrigin);
    const canLoad = $derived((!locks.summary && totals.unchecked > 0) || ((totals.unchecked > 0 || totals.hasGone) && !isPageOlder) || totals.hasUnread);
</script>


{#if locks.isRead}
    <div class="as-card-locks">
        {#if !totals.isPending}
            <div>
                {#if totals.locked > 0}
                    {totals.isMinimum ? "At least " : ""}{totals.locked.toLocaleString("en-US")} of your cards {totals.locked === 1 ? "is" : "are"} trade locked.
                {:else if locks.summary && totals.unchecked === 0 && !totals.hasGone}
                    None of your saved copies of these cards are trade locked now.
                {/if}
                {#if totals.hasBoughtDates}
                    The date can be about a day off.
                {:else if totals.hasDates}
                    The date can be up to a day late.
                {/if}
                {#if !locks.summary && totals.unchecked > 0}
                    Trade locks{totals.locked > 0 ? " of the others" : ""} aren't known, because your items {locks.isTooLarge ? "were too many to save" : "aren't loaded"}.
                {:else if totals.unchecked > 0}
                    {totals.unchecked.toLocaleString("en-US")} {totals.unchecked === 1 ? "card isn't" : "cards aren't"} in your saved items. {totals.unchecked === 1 ? "It hasn't" : "They haven't"} been checked for trade locks.
                {/if}
                {#if totals.hasGone}
                    Some cards have fewer copies on this page than {totals.hasBoughtGone ? "you had and bought" : "in your saved items"}.
                {/if}
                {#if isPageOlder && (totals.unchecked > 0 || totals.hasGone)}
                    Reload this page to update it.
                {/if}
                {#if totals.hasUnread}
                    Load your items again to see the missing dates.
                {/if}
                {#if locks.summary}
                    Items loaded {formatAge(locks.summary.loadedAt, Date.now())}.
                {/if}
            </div>
        {/if}
        {#if canLoad && !totals.isPending}
            <button type="button" disabled={locks.loading} onclick={() => locks.load()}>
                {#if locks.loading}
                    Loading your items…
                {:else}
                    {getLoadItemsText(locks.requests)}
                {/if}
            </button>
        {/if}
        {#if locks.error}
            <div role="alert">{locks.error}</div>
        {/if}
    </div>
{/if}


<style>
    .as-card-locks {
        width: 100%;
        margin-top: 8px;
        font-size: 12px;
        line-height: 1.4;
        text-align: left;
    }

    button {
        padding: 0;
        border: 0;
        background: none;
        font: inherit;
        color: #ebebeb;
        text-decoration: underline;
        cursor: pointer;

        &:hover {
            color: #fff;
        }

        &:disabled {
            cursor: wait;
        }
    }
</style>
