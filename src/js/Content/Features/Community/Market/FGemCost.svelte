<script lang="ts">
    import type Price from "@Content/Modules/Currency/Price";
    import {CardsPerBooster, type TBoosterCost} from "@Content/Modules/Market/GemCosts";

    interface Props {
        booster: TBoosterCost,
        isBooster: boolean,
        price: Promise<Price|null>
    }

    let { booster, isBooster, price }: Props = $props();

    let node = $state() as HTMLElement;

    const gems = $derived(Math.round(isBooster ? booster.gems : booster.gems / CardsPerBooster));

    export function isConnected(): boolean {
        return node?.isConnected ?? true; // not set until the first render
    }
</script>


<div bind:this={node} title={isBooster
    ? `6,000 gems divided by the ${booster.setSize} cards ${booster.isCertain ? "in the set" : "found on the market"}.`
    : `A booster pack costs ${booster.gems.toLocaleString("en-US")} gems and holds ${CardsPerBooster} random cards. This is the average for one card.`}>
    {isBooster && booster.isCertain ? "Gem cost" : "Estimated gem cost"}: {gems.toLocaleString("en-US")} gems
    {#await price then value}{#if value}({value.toString()}){/if}{:catch}{/await}
</div>


<style>
    div {
        font-size: var(--text-size-4);
        flex-grow: 1;
        display: flex;
        align-items: flex-end;
        gap: 0.3em;
    }
</style>
