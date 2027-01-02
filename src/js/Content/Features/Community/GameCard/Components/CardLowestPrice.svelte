<script lang="ts">
    import {L} from "@Core/Localization/Localization";
    import {__badge_searchInMarket, __loading} from "@Strings/_strings";
    import {untrack} from "svelte";
    import {formatCopies, getLowestCopies} from "@Content/Modules/Market/bidPrice";
    import findCardListing from "@Content/Features/Community/GameCard/findCardListing";
    import Price from "@Content/Modules/Currency/Price";
    import type {TMarketSearchAsset} from "@Content/Modules/Market/MarketSearch";
    import type GameOrders from "@Content/Features/Community/GameCard/GameOrders.svelte";
    import OtherAccountOrders from "@Content/Features/Community/GameCard/Components/OtherAccountOrders.svelte";
    import OrderStatus from "@Content/Features/Community/GameCard/Components/OrderStatus.svelte";
    import type FoilGems from "@Content/Features/Community/GameCard/FoilGems.svelte";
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
        foils: FoilGems|null, // on the page of the foil badge
        isMissing: boolean,
        isOwned: boolean, // neither for a card the page calls owned without having a copy, like all cards of a finished badge
        onprice: (price: Price|null, card: CardBid) => void // null when none are for sale
    }

    let {
        appid,
        cardName,
        foil,
        assets,
        status,
        bids,
        orders,
        foils,
        isMissing,
        isOwned,
        onprice
    }: Props = $props();

    let promise: Promise<void> = $state(new Promise(() => {}));

    let searched: Price|null = $state(null);
    let uriPath: string|null = $state(null);
    let listed: number|undefined = $state();
    let card: CardBid|null = $state(null);
    // From the same source as the number for sale
    const price = $derived.by(() => card?.listing
        ? card.listing.price === null ? null : new Price(card.listing.price / 100)
        : searched);
    const copies = $derived.by(() => card?.bid && card.listing?.isFromBid ? getLowestCopies(card.bid) : null); // at that price
    const forSale = $derived.by(() => card?.listing ? card.listing.forSale : listed ?? null);
    let isFound: boolean = $state(false); // the listings are loaded, whether this card has one or not
    const order = $derived.by(() => isFound && orders ? orders.getCard(card?.marketHash ?? null, cardName, foil) : null);

    const saved = $derived.by(() => card && foils ? foils.getSaved(card.marketHash) : null);
    let isClosed: boolean = $state(false);

    $effect(() => {
        status.then(market => isClosed = market === "closed");
    });

    $effect(() => {
        const loading = (async () => {
            const asset = findCardListing(await assets, cardName, foil);
            if (!asset && card) { // it was for sale in the prices from before
                listed = undefined;
                searched = null;
            } else if (asset) {
                uriPath = encodeURIComponent(asset.strHash);
                listed = asset.cSellOrders;
                searched = Price.parseFromString(asset.strMinSellSubtotal);
                card = bids.add(asset.strHash, isMissing ? "missing" : isOwned ? "owned" : null);
            }
            isFound = true;
        })();
        if (!untrack(() => isFound)) { // newer prices replace the ones that are shown
            promise = loading;
        }
    });

    $effect(() => {
        if (card) {
            onprice(price, card);
        }
    });
</script>


<span>
    {#await promise}
        {L(__loading)}
    {:then _}
        {#if uriPath}
            <a href="https://steamcommunity.com/market/listings/753/{uriPath}">Lowest price:</a>
            {price ? formatCopies(price, copies) : "None"}
        {:else}
            {#await status then market}{#if market !== "closed"}<!-- nothing to find otherwise -->
            <a href="https://steamcommunity.com/market/search?category_item_class=item_class_5&category_item_class=item_class_2&category_Game=app_{appid}&appid=753&q={encodeURIComponent(cardName)}&sort=4&dir=2"
               target="_blank">
            {L(__badge_searchInMarket)}
        </a>{/if}{/await}
        {/if}
    {/await}
</span>
{#if card}
    <CardHighestBid {bids} {card} />
    {#if forSale !== null}
        <span class="for-sale"><span>For sale:</span> {forSale.toLocaleString("en-US")}</span>
    {/if}
    {#if card.bid?.wanted !== undefined}
        <span class="for-sale"><span>Total wanted:</span> {card.bid.wanted.toLocaleString("en-US")}</span>
    {/if}
{/if}
{#if saved !== null}
    <span class="cheap" title="Compared to what its gems cost in a Sack of Gems.">Cheaper than its gems by {new Price(saved / 100, foils!.sack!.currency).toString()}</span>
{/if}
{#if order}
    <span class="order"><span>Your bid:</span> {formatCopies(new Price(order.price / 100, order.currency), order.quantity)}</span>
    <OrderStatus {order} bid={card?.bid ?? null} {isClosed} loadedAt={orders!.loadedAt} {isOwned} />
{/if}
{#if card && orders}
    <OtherAccountOrders orders={orders.getOthers(card.marketHash)} bid={card.bid} />
{/if}


<style>
    span {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        font-size: 12px;
        white-space: nowrap;
    }

    .order,
    .cheap {
        color: #a4d007;
    }

    .cheap {
        padding: 0 2px;
        margin-top: 2px;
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