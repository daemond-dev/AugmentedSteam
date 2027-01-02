<script lang="ts">
    import type CardBids from "@Content/Features/Community/GameCard/CardBids.svelte";

    interface Props {
        bids: CardBids,
        isOwn: boolean // the user's own page
    }

    let { bids, isOwn }: Props = $props();

    const missing = $derived(bids.missingToLoad.length);
    const owned = $derived(isOwn ? bids.ownedToLoad.length : 0);
</script>


{#snippet button(label: string, count: number, isLoading: boolean, load: () => Promise<void>)}
    <button type="button"
            class="btn_grey_grey btn_medium"
            class:btn_disabled={isLoading}
            disabled={isLoading}
            onclick={load}>
        <span>{label} ({count} {count === 1 ? "request" : "requests"})</span>
    </button>
{/snippet}

{#if missing > 0}
    {@render button("Show missing cards", missing, bids.missingLoading !== null, () => bids.loadMissing())}
{/if}
{#if owned > 0}
    {@render button("Show owned cards", owned, bids.ownedLoading !== null, () => bids.loadOwned())}
{/if}


<style>
    button {
        margin: 0 0 3px 3px;
    }
</style>
