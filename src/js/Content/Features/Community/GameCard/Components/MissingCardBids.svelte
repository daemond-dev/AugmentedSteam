<script lang="ts">
    import type CardBids from "@Content/Features/Community/GameCard/CardBids.svelte";

    interface Props {
        bids: CardBids
    }

    let { bids }: Props = $props();

    let loading: boolean = $state(false);
    let total: number = $derived(bids.missing.length);
    let loaded: number = $derived(bids.missing.filter(card => card.bid).length);

    async function handleClick(): Promise<void> {
        loading = true;
        await bids.loadMissing();
        loading = false;
    }
</script>


{#if total > 0}
    <button type="button"
            class="btn_grey_grey btn_medium"
            class:btn_disabled={loading || loaded === total}
            disabled={loading || loaded === total}
            title="Shows the highest bid for each card that's missing. Sends Steam one request per card."
            onclick={handleClick}>
        <span>{loading ? `Loading ${loaded + 1 > total ? total : loaded + 1} of ${total}` : "Show missing cards"}</span>
    </button>
{/if}


<style>
    button {
        margin-left: 3px;
    }

    /* Narrower than Steam's buttons, so all four fit in one row */
    button > span {
        padding: 0 10px;
    }
</style>
