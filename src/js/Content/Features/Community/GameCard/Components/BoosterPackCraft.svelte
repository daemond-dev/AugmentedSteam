<script lang="ts">
    import Price from "@Content/Modules/Currency/Price";
    import type {PackCraft} from "@Content/Features/Community/GameCard/FCardMarketLinks";
    import {CardsPerBooster} from "@Content/Modules/Market/GemCosts";
    import type {TMarketBid} from "@Content/Modules/Market/MarketBids";
    import {getGemsCost} from "@Content/Modules/Market/profit";

    interface Props {
        appid: number,
        craft: Promise<PackCraft|null>
    }

    let { appid, craft: craftPromise }: Props = $props();

    function formatGems(gems: number): string {
        return Math.round(gems).toLocaleString("en-US");
    }

    function formatCost(gems: number, sack: TMarketBid|null): string {
        if (!sack || sack.lowestListing <= 0) {
            return `${formatGems(gems)} gems · ${formatGems(gems / CardsPerBooster)}/card`;
        }
        const cost = getGemsCost(gems, sack.lowestListing) / 100;
        return `${new Price(cost, sack.currency).toString()} · ${new Price(cost / CardsPerBooster, sack.currency).toString()}/card`;
    }
</script>


{#await craftPromise then craft}
    {#if craft}
        <a class="btn_medium {craft.isListed ? "btn_darkblue_white_innerfade" : "btn_grey_grey"}"
           href="https://steamcommunity.com/tradingcards/boostercreator/#{appid}"
           title="Costs {formatGems(craft.gems)} gems. Opens Steam's Booster Pack Creator."
           target="_blank">
            <span>Craft booster pack ({#await craft.sack}{formatCost(craft.gems, null)}{:then sack}{formatCost(craft.gems, sack)}{/await})</span>
        </a>
    {/if}
{/await}


<style>
    a {
        margin-left: 3px;
    }
</style>
