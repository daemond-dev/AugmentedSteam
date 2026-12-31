<script lang="ts">
    import Price from "@Content/Modules/Currency/Price";
    import type FoilGems from "@Content/Features/Community/GameCard/FoilGems.svelte";

    interface Props {
        foils: FoilGems
    }

    let { foils }: Props = $props();

    function format(amount: number): string {
        return new Price(amount / 100, foils.sack!.currency).toString();
    }

    function getName(marketHash: string): string {
        return marketHash.replace(/^\d+-/, "").replace(/ \([^()]*\)$/, "");
    }
</script>


{#if foils.listings.length > 0}
    <div class="as-foil-gems">
        {#if foils.gems === 0}
            <div>Foil cards of this game can't be turned into gems.</div>
        {:else if foils.isKnown}
            <div>Each foil card turns into {foils.gems!.toLocaleString("en-US")} gems. In a Sack of Gems they cost {format(foils.value)}.</div>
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
        {:else if foils.requests > 0}
            <button type="button" disabled={foils.isLoading} onclick={() => foils.load()}
                    title="Shows which foil cards are listed for less than the gems they turn into. The gem value is saved for good.">
                {foils.isLoading ? "Loading…" : `Compare foil cards with gems (${foils.requests} ${foils.requests === 1 ? "request" : "requests"})`}
            </button>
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

    button {
        padding: 0;
        border: 0;
        background: none;
        font: inherit;
        color: #ebebeb;
        text-decoration: underline;
        cursor: pointer;

        &:hover {
            color: #fff;
        }

        &:disabled {
            cursor: wait;
        }
    }
</style>
