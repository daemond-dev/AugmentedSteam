<script lang="ts">
    import {L} from "@Core/Localization/Localization";
    import {__badge_searchInMarket, __loading, __lowestPrice} from "@Strings/_strings";
    import {onMount} from "svelte";
    import Price from "@Content/Modules/Currency/Price";
    import type {TMarketSearchAsset} from "@Content/Modules/Market/MarketSearch";
    import type GameOrders from "@Content/Features/Community/GameCard/GameOrders.svelte";
    import CardHighestBid from "@Content/Features/Community/GameCard/Components/CardHighestBid.svelte";
    import type CardBids from "@Content/Features/Community/GameCard/CardBids.svelte";
    import type {GameMarketStatus} from "@Content/Features/Community/GameCard/FCardMarketLinks";
    import type {CardBid} from "@Content/Features/Community/GameCard/CardBids.svelte";

    interface Props {
        appid: number,
        cardName: string,
        foil: boolean,
        assets: Promise<TMarketSearchAsset[]|null>,
        status: Promise<GameMarketStatus>,
        bids: CardBids,
        orders: GameOrders|null,
        isMissing: boolean,
        onprice: (price: Price) => void
    }

    let {
        appid,
        cardName,
        foil,
        assets,
        status,
        bids,
        orders,
        isMissing,
        onprice
    }: Props = $props();

    let promise: Promise<void> = $state(new Promise(() => {}));

    let price: Price|null = $state(null);
    let uriPath: string|null = $state(null);
    let listed: number|undefined = $state();
    let card: CardBid|null = $state(null);
    let isFound: boolean = $state(false); // the listings are loaded, whether this card has one or not
    const order = $derived.by(() => isFound && orders ? orders.getCard(card?.marketHash ?? null, cardName, foil) : null);

    onMount(() => {
        promise = (async () => {
            const assetList = await assets;
            if (assetList) {
                let marketHash: string|null = null;
                for (const asset of assetList) {
                    if (foil != asset.strHash.includes("Foil")) {
                        continue;
                    }

                    if ([
                        asset.asset_description.market_name,
                        asset.asset_description.market_name.replace(/\s+\(.+\)/, "") // remove suffixes like (Trading Card) or (Foil)
                    ].includes(cardName)) {
                        marketHash = asset.strHash;
                        uriPath = encodeURIComponent(asset.strHash);
                        listed = asset.cSellOrders;
                        const parsed = Price.parseFromString(asset.strMinSellSubtotal);
                        if (parsed) {
                            price = parsed
                            onprice(price);
                        }
                    }
                }
                if (marketHash) {
                    card = bids.add(marketHash, isMissing);
                }
            }
            isFound = true;
        })();
    })
</script>


<span>
    {#await promise}
        {L(__loading)}
    {:then _}
        {#if uriPath}
            <a href="https://steamcommunity.com/market/listings/753/{uriPath}">{L(__lowestPrice)}</a>
            {price?.toString() ?? "N/A"}
        {:else}
            {#await status then market}{#if market !== "closed"}<!-- nothing to find otherwise -->
            <a href="https://steamcommunity.com/market/search?category_item_class=item_class_5&category_item_class=item_class_2&category_Game=app_{appid}&appid=753&q={cardName}&sort=4&dir=2"
               target="_blank">
            {L(__badge_searchInMarket)}
        </a>{/if}{/await}
        {/if}
    {/await}
</span>
{#if card}
    {@const forSale = card.bid?.forSale ?? listed}
    <CardHighestBid {bids} {card} />
    {#if forSale !== undefined}
        <span class="for-sale"><span>For sale:</span> {forSale.toLocaleString("en-US")}</span>
    {/if}
{/if}
{#if order}
    <span class="order"><span>Your buy order:</span> {order.quantity.toLocaleString("en-US")} at {new Price(order.price / 100, order.currency).toString()}</span>
{/if}


<style>
    span {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        font-size: 12px;
    }

    .order {
        color: #a4d007;
    }

    .for-sale > span,
    .order > span {
        padding: 0 2px;
        margin-top: 2px;
    }

    a {
        padding: 0 2px;
        margin-top: 2px;

        &:hover {
            text-decoration: underline;
        }
    }
</style>