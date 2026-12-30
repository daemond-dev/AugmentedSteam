<script lang="ts">
    import type Price from "@Content/Modules/Currency/Price";
    import {CardsPerBooster, type TBoosterCost} from "@Content/Modules/Market/GemCosts";
    import {formatPackPrice} from "@Content/Modules/Market/packPrice";

    interface Props {
        booster: TBoosterCost,
        isBooster: boolean,
        price: Promise<Price|null>,
        profit: Promise<string|null> // for booster packs
    }

    let { booster, isBooster, price, profit }: Props = $props();

    let node = $state() as HTMLElement;

    const gems = $derived(Math.round(isBooster ? booster.gems : booster.gems / CardsPerBooster));

    export function isConnected(): boolean {
        return node?.isConnected ?? true; // not set until the first render
    }
</script>


<div class="lines" bind:this={node}>
    <div title={isBooster
        ? `6,000 gems divided by the ${booster.setSize} cards ${booster.isCertain ? "in the set" : "found on the market"}.`
        : `A booster pack costs ${booster.gems.toLocaleString("en-US")} gems and holds ${CardsPerBooster} random cards. This is the average for one card.`}>
        {isBooster && booster.isCertain ? "Gem cost" : "Estimated gem cost"}: {gems.toLocaleString("en-US")} gems
        {#await price then value}{#if value}({isBooster ? formatPackPrice(value.value, value.currency) : value.toString()}){/if}{:catch}{/await}
    </div>
    {#await profit then value}
        {#if value}
            <div title="What you receive after fees, minus what the gems cost.">Craft and sell to the highest bid: {value}</div>
        {/if}
    {/await}
</div>


<style>
    .lines {
        font-size: var(--text-size-4);
        flex-grow: 1;
        display: flex;
        flex-direction: column;
        justify-content: flex-end;
    }
</style>
