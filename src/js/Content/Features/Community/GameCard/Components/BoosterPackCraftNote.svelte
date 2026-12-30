<script lang="ts">
    import type {PackCraft} from "@Content/Features/Community/GameCard/FCardMarketLinks";

    interface Props {
        craft: Promise<PackCraft|null>
    }

    let { craft: craftPromise }: Props = $props();
</script>


{#await craftPromise then craft}
    {#if craft && !craft.isListed}
        <div>Steam's Booster Pack Creator didn't list this game when you last opened it, so you may not be able to craft this pack.</div>
    {/if}
{/await}


<style>
    div {
        width: 100%;
        margin-top: 8px;
        font-size: 12px;
    }
</style>
