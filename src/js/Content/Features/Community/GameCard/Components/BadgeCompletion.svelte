<script lang="ts">
    import {addPrices, formatCost, formatSmartCost} from "@Content/Features/Community/Badges/badgeCost";
    import type CardBids from "@Content/Features/Community/GameCard/CardBids.svelte";
    import type {CardBid} from "@Content/Features/Community/GameCard/CardBids.svelte";
    import type SetPrices from "@Content/Features/Community/GameCard/SetPrices.svelte";
    import type Price from "@Content/Modules/Currency/Price";
    import {formatAge, isOld} from "@Content/Modules/Market/age";
    import {getSalesRates, type GetSalesRate} from "@Content/Modules/Market/marketSpeed";
    import getSmartCost from "@Content/Modules/Market/smartCost";

    interface Props {
        bids: CardBids,
        prices: SetPrices
    }

    let { bids, prices }: Props = $props();

    let missing: Array<{price: Price|null, card: CardBid}|null> = $state.raw([]); // null for a card nobody sells
    let getRate: GetSalesRate|null = $state.raw(null); // how often each card sells, from what's saved

    const cost = $derived(addPrices(missing.map(entry => entry?.price?.value ?? null)));
    const smart = $derived.by(() => {
        const rate = getRate;
        return rate && getSmartCost(missing.map(entry => ({
            bid: entry?.card.bid ? {...entry.card.bid, loadedAt: entry.card.loadedAt, staleAt: entry.card.staleAt} : null,
            listing: {
                price: entry?.price ? Math.round(entry.price.value * 100) : null,
                loadedAt: entry?.card.listing ? entry.card.listing.loadedAt : prices.loadedAt
            },
            salesPerDay: entry && rate(entry.card.marketHash)
        })), bids.now);
    });

    $effect(() => {
        void bids.now; // also after something was loaded
        getSalesRates(753).then(rates => getRate = rates).catch(e => console.error(e));
    });

    export function update(costMap: Map<string, {price: Price|null, card: CardBid}|null>) {
        missing = Array.from(costMap.values());
    }
</script>


{#if smart}
    <div class="badge_info_unlocked">{formatSmartCost(smart.amount / 100)}{isOld(smart.loadedAt, bids.now) ? `, checked ${formatAge(smart.loadedAt, bids.now)}` : ""}</div>
{:else if cost.amount > 0}
    <div class="badge_info_unlocked">{formatCost(cost)}</div>
{/if}


<style>
    div {
        margin-left: 12px;
        margin-top: 6px;
    }
</style>
