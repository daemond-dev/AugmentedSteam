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

    const hasMissing = $derived(missingLoading !== null || missingLeft > 0);
    const hasOwned = $derived(isOwn && (ownedLoading !== null || ownedLeft > 0));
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


{#if hasMissing}
    <button type="button"
            class="btn_grey_grey btn_medium"
            class:btn_disabled={missingLoading}
            disabled={missingLoading !== null}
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
{#if hasOwned}
    <button type="button"
            class="btn_grey_grey btn_medium"
            class:btn_disabled={ownedLoading}
            disabled={ownedLoading !== null}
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
{#if !hasMissing && !hasOwned && loadedText}
    <div class="loaded" role="status">{loadedText}</div>
{/if}


<style>
    .loaded {
        margin: 8px 3px;
        color: #8f98a0;
        font-size: 12px;
    }

    button {
        margin-left: 3px;
    }

    /* Narrower than Steam's buttons, so they fit in fewer rows */
    button > span {
        padding: 0 10px;
    }
</style>
