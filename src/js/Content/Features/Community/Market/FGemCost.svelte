<script lang="ts">
    import type {UsualPrice} from "@Content/Features/Community/Market/FGemCost";
    import type Price from "@Content/Modules/Currency/Price";
    import {CardsPerBooster, type TBoosterCost} from "@Content/Modules/Market/GemCosts";
    import {formatPackPrice} from "@Content/Modules/Market/packPrice";

    interface Props {
        booster: TBoosterCost,
        isBooster: boolean,
        price: Promise<Price|null>,
        profit: Promise<string|null>, // for booster packs
        usual: Promise<UsualPrice|null> // for booster packs
    }

    let { booster, isBooster, price, profit, usual }: Props = $props();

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
    {#await usual then value}
        {#if value}
            <div title={value.profit || value.listing
                ? "The lowest of what people usually paid in the last 30 days, in the last 90 days and for the last few copies."
                : "The lower one of what people usually paid in the last 30 days and in the last 90 days."}>
                Usual price: {value.price}, {value.count.toLocaleString("en-US")} sold in 30 days{value.isSellingLess ? ` and ${value.longCount.toLocaleString("en-US")} in 90 days` : ""}
            </div>
            {#if value.profit}
                {#if value.next}
                    <div>Next listing: {value.next}</div>
                {/if}
                <div title="What you receive at that price after fees, minus the lowest listing.">
                    Buy at the lowest listing and sell at the {value.next ? "next one" : "usual price"}: {value.profit}
                </div>
                <div>Steam doesn't let you sell it again for 7 days.</div>
            {:else if value.listing}
                <div title="Other copies can be for sale at the same price, and those sell first.">Lowest listing: {value.listing}</div>
            {:else if value.ratio !== null}
                <div>Lowest listing is {value.ratio.toFixed(1)} times the usual price</div>
            {/if}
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
