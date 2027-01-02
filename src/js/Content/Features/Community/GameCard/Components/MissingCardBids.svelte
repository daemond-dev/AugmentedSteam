<script lang="ts">
    import {onMount} from "svelte";
    import {formatAge, isOld} from "@Content/Modules/Market/age";
    import type CardBids from "@Content/Features/Community/GameCard/CardBids.svelte";
    import type {CardBid} from "@Content/Features/Community/GameCard/CardBids.svelte";

    interface Props {
        bids: CardBids,
        isOwn: boolean // the user's own page
    }

    let { bids, isOwn }: Props = $props();

    function countLoaded(cards: CardBid[]|null): number {
        return cards?.filter(card => card.bid && !card.isOld && !card.loading).length ?? 0;
    }

    // Both can load at once
    const progress = $derived.by(() => {
        const total = (bids.missingLoading?.length ?? 0) + (bids.ownedLoading?.length ?? 0);
        const loaded = countLoaded(bids.missingLoading) + countLoaded(bids.ownedLoading);
        return total > 0 ? `Loading card bids, ${Math.min(loaded + 1, total)} of ${total}` : null;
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
