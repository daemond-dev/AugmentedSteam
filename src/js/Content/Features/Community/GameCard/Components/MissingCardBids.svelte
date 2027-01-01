<script lang="ts">
    import {onMount} from "svelte";
    import type CardBids from "@Content/Features/Community/GameCard/CardBids.svelte";
    import type {CardBid} from "@Content/Features/Community/GameCard/CardBids.svelte";

    interface Props {
        bids: CardBids,
        isOwn: boolean // the user's own page
    }

    let { bids, isOwn }: Props = $props();

    let loading: boolean = $state(false);
    let total: number = $derived(bids.missing.length);
    let loaded: number = $derived(bids.missing.filter(card => card.bid).length);

    function formatRequests(count: number): string {
        return count > 0 ? ` (${count} ${count === 1 ? "request" : "requests"})` : "";
    }

    async function handleClick(): Promise<void> {
        loading = true;
        await bids.loadMissing();
        loading = false;
    }

    let ownedLoading = $state.raw<CardBid[]|null>(null);
    let ownedLeft: number = $derived(bids.ownedToLoad.length);
    let ownedLoaded: number = $derived.by(() => ownedLoading?.filter(card => card.bid && !card.isOld && !card.loading).length ?? 0);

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


{#if total > 0}
    <button type="button"
            class="btn_grey_grey btn_medium"
            class:btn_disabled={loading || loaded === total}
            disabled={loading || loaded === total}
            title="Shows the highest bid for each card that's missing"
            onclick={handleClick}>
        <span>{loading ? `Loading ${loaded + 1 > total ? total : loaded + 1} of ${total}` : `Show missing cards${formatRequests(total - loaded)}`}</span>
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
