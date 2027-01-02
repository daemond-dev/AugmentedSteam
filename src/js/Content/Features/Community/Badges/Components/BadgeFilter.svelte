<script lang="ts">
    import {L} from "@Core/Localization/Localization";
    import {__binderView, __theworddefault, __view} from "@Strings/_strings";
    import HoverDropdown from "@Content/Modules/Widgets/HoverDropdown.svelte";
    import {getRequestsText, type BadgeFilters} from "@Content/Features/Community/Badges/badgeFilters.svelte";

    interface Props {
        filters: BadgeFilters,
        isOwnProfile: boolean, // the others don't say which drops, bids or duplicates there are
        onchange: () => void,
        ononly: () => void,
        ondrops: () => void,
        onothers: () => void,
        onview: (isBinder: boolean) => void
    }

    let {filters, isOwnProfile, onchange, ononly, ondrops, onothers, onview}: Props = $props();

    const hasMore = $derived(filters.covered > 0 || filters.closed > 0 || (isOwnProfile && (filters.finished > 0 || filters.hasOthers)));
    const place = $derived(filters.allPages ? " on this page" : "");
    const activeText = $derived.by(() => {
        if (!isOwnProfile && !hasMore) {
            return L(__view);
        }
        return filters.shown < filters.total ? `Filter: ${filters.shown} of ${filters.total}` : "Filter";
    });
</script>


<HoverDropdown {activeText}>
    {#if isOwnProfile}
        <li class="as-note">Only show</li>
        <li><label><input type="checkbox" bind:checked={filters.onlyDuplicates} onchange={ononly} disabled={filters.duplicates === null && !filters.onlyDuplicates}>
            With duplicates {filters.duplicates === null ? "(inventory not loaded)" : `(${filters.duplicates}${place})`}</label></li>
        <li><label><input type="checkbox" bind:checked={filters.onlyReady} onchange={ononly}> Ready to craft ({filters.ready}{place})</label></li>
        <li><label><input type="checkbox" bind:checked={filters.onlyDrops} onchange={ondrops}> With card drops{getRequestsText(filters.allPages)}</label></li>
    {/if}
    {#if hasMore}
        <li class="as-note">Also show</li>
    {/if}
    {#if isOwnProfile && filters.finished > 0}
        <li><label><input type="checkbox" bind:checked={filters.showFinished} {onchange}> Finished badges ({filters.finished})</label></li>
    {/if}
    {#if filters.closed > 0}
        <li><label><input type="checkbox" bind:checked={filters.showClosed} {onchange}> Closed markets ({filters.closed})</label></li>
    {/if}
    {#if filters.covered > 0}
        <li><label><input type="checkbox" bind:checked={filters.showCovered} {onchange}> Highest bid on all cards ({filters.covered})</label></li>
    {/if}
    {#if isOwnProfile && filters.hasOthers}
        <li><label><input type="checkbox" bind:checked={filters.showOthers} onchange={onothers}> Unfinished from all pages{getRequestsText(filters.unfinishedPages, true)}</label></li>
    {/if}
    <li class="as-note">{L(__view)}</li>
    {#each [false, true] as isBinder}
        <li><label><input type="radio" name="as-badge-view" checked={filters.isBinder === isBinder} onchange={() => onview(isBinder)}> {L(isBinder ? __binderView : __theworddefault)}</label></li>
    {/each}
</HoverDropdown>


<style>
    label {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 5px 12px;
        font-size: 12px;
        line-height: normal;
        white-space: nowrap;
        cursor: pointer;

        &:has(:disabled) {
            opacity: 0.6;
            cursor: default;
        }
    }

    input {
        flex: none;
        margin: 0;
    }
</style>
