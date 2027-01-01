<script lang="ts">
    import type {PackCraft} from "@Content/Features/Community/GameCard/FCardMarketLinks";
    import {formatReadyTime} from "@Content/Modules/Market/readyTime";

    interface Props {
        craft: Promise<PackCraft|null>
    }

    let { craft: craftPromise }: Props = $props();
</script>


{#await craftPromise then craft}
    {#if craft && craft.others.length > 0}
        {#each craft.others as {label, readyAt}, i (i)}
            <div>{label} can craft this pack{readyAt ? ` again by ${formatReadyTime(readyAt)}` : ""}.</div>
        {/each}
    {:else if craft && !craft.isListed}
        <div>You may not be able to craft this pack. It wasn't in the Booster Pack Creator last time.</div>
    {/if}
{/await}


<style>
    div {
        width: 100%;
        margin-top: 8px;
        font-size: 12px;
    }
</style>
