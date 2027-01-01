<script lang="ts">
    import {addPrices, formatCost} from "@Content/Features/Community/Badges/badgeCost";
    import type Price from "@Content/Modules/Currency/Price";

    let cost = $state.raw({amount: 0, unpriced: 0});

    export function update(costMap: Map<string, Price|null>) {
        cost = addPrices(Array.from(costMap.values(), price => price?.value ?? null));
    }
</script>


{#if cost.amount > 0}
    <div class="badge_info_unlocked">{formatCost(cost)}</div>
{/if}


<style>
    div {
        margin-left: 12px;
        margin-top: 6px;
    }
</style>
