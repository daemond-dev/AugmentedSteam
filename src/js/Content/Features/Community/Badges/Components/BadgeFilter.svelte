<script lang="ts">
    import {L} from "@Core/Localization/Localization";
    import {__badgesAll, __badgesDrops, __show} from "@Strings/_strings";
    import HoverDropdown from "@Content/Modules/Widgets/HoverDropdown.svelte";
    import BadgeControl from "@Content/Features/Community/Badges/Components/BadgeControl.svelte";
    import {getRequestsText, type BadgeFilters} from "@Content/Features/Community/Badges/badgeFilters.svelte";

    interface Props {
        filters: BadgeFilters,
        isOwnProfile: boolean, // the others don't say which drops or bids there are
        onchange: () => void,
        onpages: () => Promise<void>
    }

    let {filters, isOwnProfile, onchange, onpages}: Props = $props();

    let areAdding: boolean = $state(false);

    async function addPages(): Promise<void> {
        await onpages(); // the tick goes when they're in the list
        areAdding = false;
    }

    const activeText = $derived.by(() => {
        if (filters.onlyDrops) {
            return L(__badgesDrops);
        }
        return filters.hidden > 0 ? `All but ${filters.hidden}` : L(__badgesAll);
    });
</script>


<BadgeControl label={L(__show)}>
    <HoverDropdown {activeText}>
        {#if isOwnProfile}
            <li><label><input type="checkbox" bind:checked={filters.onlyDrops} {onchange}> Only with card drops{getRequestsText(filters.allPages)}</label></li>
        {/if}
        {#if filters.covered > 0}
            <li><label><input type="checkbox" bind:checked={filters.showCovered} {onchange}> Highest bid on all cards ({filters.covered})</label></li>
        {/if}
        {#if isOwnProfile && filters.finished > 0}
            <li><label><input type="checkbox" bind:checked={filters.showFinished} {onchange}> Finished badges ({filters.finished})</label></li>
        {/if}
        {#if filters.closed > 0}
            <li><label><input type="checkbox" bind:checked={filters.showClosed} {onchange}> Closed markets ({filters.closed})</label></li>
        {/if}
        {#if isOwnProfile && filters.unfinishedPages !== null}
            <li><label><input type="checkbox" bind:checked={areAdding} onchange={addPages}> Unfinished on other pages{getRequestsText(filters.unfinishedPages, true)}</label></li>
        {/if}
    </HoverDropdown>
</BadgeControl>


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
    }

    input {
        flex: none;
        margin: 0;
    }
</style>
