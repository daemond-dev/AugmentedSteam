<script lang="ts">
    import {onMount} from "svelte";
    import type CardMenu from "@Content/Features/Community/GameCard/CardMenu.svelte";
    import {getLoadItemsText} from "@Content/Modules/Community/itemsLoad";
    import {getPageTime} from "@Content/Modules/Community/pageTime";
    import {formatAge} from "@Content/Modules/Market/age";
    import type CardLocks from "@Content/Features/Community/GameCard/CardLocks.svelte";

    interface Props {
        locks: CardLocks,
        menu: CardMenu|null // the button is in the note when there's none
    }

    let { locks, menu }: Props = $props();

    const pageTime = getPageTime(); // the back button can show an older page
    const totals = $derived(locks.totals);
    // Items loaded later can have copies this page doesn't count yet, or miss ones it still counts. Loading them again changes nothing.
    const isPageOlder = $derived((locks.summary?.loadedAt ?? 0) > pageTime);
    const canLoad = $derived((!locks.summary && totals.unchecked > 0) || ((totals.unchecked > 0 || totals.isUnsure) && !isPageOlder) || totals.hasUnread);

    onMount(() => menu?.add(3, () => locks.isRead && canLoad && !totals.isPending && !locks.loading
        ? [{text: getLoadItemsText(locks.requests), run: () => locks.load()}]
        : []));
</script>


{#if locks.isRead}
    <div class="as-card-locks">
        {#if !totals.isPending}
            <div>
                {#if totals.locked > 0}
                    {totals.locked < totals.possible ? "At least " : ""}{totals.locked.toLocaleString("en-US")} {totals.locked === 1 ? "card" : "cards"} trade locked.
                {:else if totals.possible > 0}
                    {totals.possible.toLocaleString("en-US")} {totals.possible === 1 ? "card" : "cards"} may be trade locked.
                {:else if locks.summary && totals.unchecked === 0}
                    None of your saved copies are trade locked.
                {/if}
                {#if totals.hasBoughtDates}
                    Dates can be a day off.
                {:else if totals.hasDates}
                    Dates can be a day late.
                {/if}
                {#if !locks.summary && totals.unchecked > 0}
                    {totals.locked > 0 ? "The others aren't checked." : "Trade locks aren't checked."}{locks.isTooLarge ? " Your inventory was too big to save." : ""}
                {:else if totals.unchecked > 0}
                    {totals.unchecked.toLocaleString("en-US")} {totals.unchecked === 1 ? "card" : "cards"} not checked{totals.locked > 0 ? "" : " for trade locks"}.
                {/if}
            </div>
            <div class="about">
                {#if isPageOlder && (totals.unchecked > 0 || totals.isUnsure)}
                    Reload this page to update.
                {/if}
                {#if totals.hasUnread}
                    Update your inventory for the missing dates.
                {/if}
                {#if locks.summary}
                    Inventory loaded {formatAge(locks.summary.loadedAt, Date.now())}.
                {/if}
            </div>
        {/if}
        {#if menu && locks.loading}
            <div role="status">Loading your inventory</div>
        {:else if !menu && canLoad && !totals.isPending}
            <button type="button" class="btn_grey_grey btn_small_thin" disabled={locks.loading} onclick={() => locks.load()}>
                <span>{locks.loading ? "Loading your inventory…" : getLoadItemsText(locks.requests)}</span>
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

    .about {
        color: #8f98a0;
    }

    button {
        margin-top: 4px;

        &:disabled {
            cursor: wait;
        }
    }
</style>
