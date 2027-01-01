<script lang="ts">
    import type {GameMarketStatus} from "@Content/Features/Community/GameCard/FCardMarketLinks";

    interface Props {
        status: Promise<GameMarketStatus>
    }

    let { status: statusPromise }: Props = $props();
</script>


{#await statusPromise then status}
    {#if status === "closed"}
        <div class="closed" role="note">This game's cards and packs can no longer be bought or sold on the market.</div>
    {:else if status === "unlisted"}
        <div role="note">None of this game's cards or packs are for sale right now.</div>
    {/if}
{/await}


<style>
    div {
        width: fit-content;
        box-sizing: border-box;
        max-width: 100%;
        margin: 0 0 12px;
        padding: 8px 12px;
        border: 1px solid #3d4450;
        border-radius: 3px;
        background: rgba(0, 0, 0, 0.3);
        color: #c6d4df;
        font-size: 14px;
    }

    .closed {
        border-color: #aa9149;
        background: #1f1d11;
        color: #ffd55f;
    }
</style>
