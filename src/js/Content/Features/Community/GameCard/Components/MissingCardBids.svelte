<script lang="ts">
    import {onMount} from "svelte";
    import type CardBids from "@Content/Features/Community/GameCard/CardBids.svelte";
    import type {CardBid} from "@Content/Features/Community/GameCard/CardBids.svelte";

    interface Props {
        bids: CardBids,
        isOwn: boolean // the user's own page
    }

    let { bids, isOwn }: Props = $props();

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

    onMount(() => {
        const onvisible = () => {
            if (document.visibilityState === "visible") {
                bids.refreshAge().catch(e => console.error(e));
            }
        };
        document.addEventListener("visibilitychange", onvisible);
        return () => document.removeEventListener("visibilitychange", onvisible);
    });
</script>


{#if bids.missing.length > 0}
    <button type="button"
            class="btn_grey_grey btn_medium"
            class:btn_disabled={missingLoading || missingLeft === 0}
            disabled={missingLoading !== null || missingLeft === 0}
            title="Shows the highest bid for each card that's missing"
            onclick={handleClick}>
        <span>
            {#if missingLoading}
                Loading {Math.min(missingLoaded + 1, missingLoading.length)} of {missingLoading.length}
            {:else}
                Show missing cards{formatRequests(missingLeft)}
            {/if}
        </span>
    </button>
{/if}
{#if isOwn && bids.owned.length > 0}
    <button type="button"
            class="btn_grey_grey btn_medium"
            class:btn_disabled={ownedLoading || ownedLeft === 0}
            disabled={ownedLoading !== null || ownedLeft === 0}
            title="Shows the highest bid for each card you have"
            onclick={handleOwnedClick}>
        <span>
            {#if ownedLoading}
                Loading {Math.min(ownedLoaded + 1, ownedLoading.length)} of {ownedLoading.length}
            {:else}
                Add owned cards{formatRequests(ownedLeft)}
            {/if}
        </span>
    </button>
{/if}


<style>
    button {
        margin-left: 3px;
    }

    /* Narrower than Steam's buttons, so they fit in fewer rows */
    button > span {
        padding: 0 10px;
    }
</style>
