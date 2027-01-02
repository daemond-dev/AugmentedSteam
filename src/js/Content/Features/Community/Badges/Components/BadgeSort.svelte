<script lang="ts">
    import {getRequestsText, type BadgeFilters} from "@Content/Features/Community/Badges/badgeFilters.svelte";
    import type {BadgeOrder} from "@Content/Features/Community/Badges/badgeListState";
    import {untrack} from "svelte";
    import {L} from "@Core/Localization/Localization";
    import {__cardsRemain, __mostDrops, __sortBy} from "@Strings/_strings";
    import HoverDropdown from "@Content/Modules/Widgets/HoverDropdown.svelte";

    interface Props {
        filters: BadgeFilters,
        isOwnProfile: boolean,
        native: Array<[string, string]>,
        activeText: string,
        order: BadgeOrder|null, // the one to start with, null for the one Steam sent
        onnative: (sort: string) => void, // just before Steam's page in that order opens
        onoutbid: () => void,
        oncost: () => void,
        ondrops: () => void,
        onremain: () => void
    }

    const OutbidText = "Outbid first (this page)";
    const CostText = "Lowest cost first";

    let {
        filters,
        isOwnProfile,
        native,
        activeText,
        order,
        onnative,
        onoutbid: onoutbid_,
        oncost: oncost_,
        ondrops: ondrops_,
        onremain: onremain_
    }: Props = $props();

    untrack(() => {
        if (order) {
            activeText = {outbid: OutbidText, cost: CostText, drops: L(__mostDrops), remain: L(__cardsRemain)}[order];
        }
    });

    function onoutbid(): void {
        activeText = OutbidText;
        onoutbid_();
    }

    function oncost(): void {
        activeText = CostText;
        oncost_();
    }

    function ondrops(): void {
        activeText = L(__mostDrops);
        ondrops_();
    }

    function onremain(): void {
        activeText = L(__cardsRemain);
        onremain_();
    }
</script>


<HoverDropdown {activeText} label={L(__sortBy)}>
        {#each native as [sort, label]}
            <li><a href="?sort={sort}" onclick={() => onnative(sort)}>{label}</a></li>
        {/each}

        {#if isOwnProfile}
            <li><button type="button" onclick={ondrops}>{L(__mostDrops)}{getRequestsText(filters.allPages)}</button></li>
            <li><button type="button" onclick={onremain}>{L(__cardsRemain)}{getRequestsText(filters.unfinishedPages, true)}</button></li>
            <li><button type="button" onclick={onoutbid}>{OutbidText}</button></li>
            <li><button type="button" onclick={oncost}>{CostText}{getRequestsText(filters.unfinishedPages, true)}</button></li>
        {/if}
</HoverDropdown>
