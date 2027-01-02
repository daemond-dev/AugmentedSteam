<script lang="ts">
    import {onMount} from "svelte";
    import {formatAge, isOld} from "@Content/Modules/Market/age";
    import type CardBids from "@Content/Features/Community/GameCard/CardBids.svelte";
    import type CardMenu from "@Content/Features/Community/GameCard/CardMenu.svelte";
    import type {CardBid} from "@Content/Features/Community/GameCard/CardBids.svelte";

    interface Props {
        bids: CardBids,
        menu: CardMenu,
        isOwn: boolean // the user's own page
    }

    let { bids, menu, isOwn }: Props = $props();

    // The ones that are loading since the click
    let missingLoading = $state.raw<CardBid[]|null>(null);
    let missingLeft: number = $derived(bids.missingToLoad.length);
    let missingLoaded: number = $derived(countLoaded(missingLoading));

    function countLoaded(cards: CardBid[]|null): number {
        return cards?.filter(card => card.bid && !card.isOld && !card.loading).length ?? 0;
    }

    function formatRequests(count: number): string {
        return count > 0 ? ` (${count} ${count === 1 ? "request" : "requests"})` : "";
    }

    async function handleClick(): Promise<void> {
        missingLoading = bids.missingToLoad;
        await bids.loadMissing();
        missingLoading = null;
    }

    let ownedLoading = $state.raw<CardBid[]|null>(null);
    let ownedLeft: number = $derived(bids.ownedToLoad.length);
    let ownedLoaded: number = $derived(countLoaded(ownedLoading));

    async function handleOwnedClick(): Promise<void> {
        ownedLoading = bids.ownedToLoad;
        await bids.loadOwned();
        ownedLoading = null;
    }

    onMount(() => menu.add(1, () => [
        ...missingLeft > 0 && !missingLoading ? [{text: `Show missing cards${formatRequests(missingLeft)}`, run: handleClick}] : [],
        ...isOwn && ownedLeft > 0 && !ownedLoading ? [{text: `Add owned cards${formatRequests(ownedLeft)}`, run: handleOwnedClick}] : []
    ]));

    // Both can load at once
    const progress = $derived.by(() => {
        const total = (missingLoading?.length ?? 0) + (ownedLoading?.length ?? 0);
        return total > 0 ? `Loading card bids, ${Math.min(missingLoaded + ownedLoaded + 1, total)} of ${total}` : null;
    });
    const loadedText = $derived.by(() => {
        const times = [...bids.missing, ...isOwn ? bids.owned : []].filter(({bid}) => bid).map(({loadedAt}) => loadedAt ?? bids.now);
        const oldest = Math.min(...times);
        return times.length === 0 ? null : `Card bids loaded ${isOld(oldest, bids.now, 60 * 1000) ? formatAge(oldest, bids.now) : "just now"}.`;
    });

    onMount(() => {
        const onvisible = () => {
            if (document.visibilityState === "visible") {
                bids.refresh().catch(e => console.error(e));
            }
        };
        document.addEventListener("visibilitychange", onvisible);
        return () => document.removeEventListener("visibilitychange", onvisible);
    });
</script>


{#if progress ?? loadedText}
    <div role="status">{progress ?? loadedText}</div>
{/if}


<style>
    div {
        width: 100%;
        margin-top: 8px;
        color: #8f98a0;
        font-size: 12px;
    }
</style>
