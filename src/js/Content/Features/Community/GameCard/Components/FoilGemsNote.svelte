<script lang="ts">
    import {onMount} from "svelte";
    import type CardMenu from "@Content/Features/Community/GameCard/CardMenu.svelte";
    import Price from "@Content/Modules/Currency/Price";
    import type FoilGems from "@Content/Features/Community/GameCard/FoilGems.svelte";

    interface Props {
        foils: FoilGems,
        menu: CardMenu
    }

    let { foils, menu }: Props = $props();

    function format(amount: number): string {
        return new Price(amount / 100, foils.sack!.currency).toString();
    }

    function getName(marketHash: string): string {
        return marketHash.replace(/^\d+-/, "").replace(/ \([^()]*\)$/, "");
    }

    onMount(() => menu.add(2, () => foils.listings.length > 0 && foils.gems !== 0 && !foils.isKnown && foils.requests > 0 && !foils.isLoading
        ? [{text: `Compare foil cards with gems (${foils.requests} ${foils.requests === 1 ? "request" : "requests"})`, run: () => foils.load()}]
        : []));
</script>


{#if foils.listings.length > 0 && (foils.gems === 0 || foils.isKnown || foils.isLoading || foils.error)}
    <div class="as-foil-gems">
        {#if foils.gems === 0}
            <div>Foil cards of this game can't be turned into gems.</div>
        {:else if foils.isKnown}
            <div>Each foil card gives {foils.gems!.toLocaleString("en-US")} gems, {format(foils.value)} at the price of a sack.</div>
            {#if foils.cheap.length > 0}
                <div>{foils.cheap.length === 1 ? "1 foil card is" : `${foils.cheap.length} foil cards are`} listed for less:</div>
                <ul>
                    {#each foils.cheap as {marketHash, price, forSale, saved} (marketHash)}
                        <li>
                            <a href="https://steamcommunity.com/market/listings/753/{encodeURIComponent(marketHash)}" target="_blank">{getName(marketHash)}</a>
                            at {format(price)}, <span class="saved">{format(saved)} less</span>{forSale === null ? "" : `, ${forSale.toLocaleString("en-US")} for sale at any price`}
                        </li>
                    {/each}
                </ul>
            {:else}
                <div>No foil card is listed for less.</div>
            {/if}
        {:else if foils.isLoading}
            <div role="status">Loading the gem value of the foil cards</div>
        {/if}
        {#if foils.error}
            <div role="alert">{foils.error}</div>
        {/if}
    </div>
{/if}


<style>
    .as-foil-gems {
        width: 100%;
        margin-top: 8px;
        font-size: 12px;
        line-height: 1.4;
        text-align: left;
    }

    ul {
        margin: 2px 0 0;
        padding: 0 0 0 16px;
    }

    a {
        text-decoration: underline;
    }

    .saved {
        color: #a4d007;
    }
</style>
