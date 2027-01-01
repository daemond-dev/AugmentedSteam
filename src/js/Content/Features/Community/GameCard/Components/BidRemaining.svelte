<script lang="ts">
    import {getAccountLabel} from "@Content/Modules/Market/CraftablePacks";
    import {BidHashes, formatStep, getBidPrice, type BidType} from "@Content/Modules/Market/bidPrice";
    import {formatCardsPrice} from "@Content/Modules/Market/packPrice";
    import {formatAge} from "@Content/Modules/Market/age";
    import Price from "@Content/Modules/Currency/Price";
    import type {TMarketSearchAsset} from "@Content/Modules/Market/MarketSearch";
    import type GameOrders from "@Content/Features/Community/GameCard/GameOrders.svelte";
    import type CardBids from "@Content/Features/Community/GameCard/CardBids.svelte";
    import {onMount, tick} from "svelte";
    import type {GameMarketStatus} from "@Content/Features/Community/GameCard/FCardMarketLinks";

    interface Props {
        link: HTMLAnchorElement, // Steam's own, to buy the remaining cards
        hashes: string[],
        assets: Promise<TMarketSearchAsset[]|null>,
        bids: CardBids,
        orders: GameOrders|null,
        ordersLoaded: Promise<void>, // also when it failed
        status: Promise<GameMarketStatus>
    }

    let { link, hashes, assets, bids, orders, ordersLoaded, status: statusPromise }: Props = $props();

    // svelte-ignore state_referenced_locally
    const url = link.href;
    // svelte-ignore state_referenced_locally
    const label = link.querySelector("span") ?? link;
    // svelte-ignore state_referenced_locally
    const allCards = hashes.map(hash => bids.add(hash, null));
    const total = document.createTextNode("");
    label.append(total);

    let prices: Map<string, number> = $state.raw(new Map());
    // A card with a buy order is on its way already
    const cards = $derived(allCards.filter(({marketHash}) => !orders?.had(marketHash)));
    const ordered = $derived(allCards.filter(({marketHash}) => orders?.has(marketHash)).length);
    const ended = $derived(orders?.isLoaded ? allCards.length - cards.length - ordered : 0); // filled or cancelled

    // The other account's orders for these cards. A higher bid goes over its own.
    const competing = $derived.by(() => {
        const labels: Map<string, number> = new Map();
        for (const other of cards.flatMap(({marketHash}) => orders?.getOthers(marketHash) ?? [])) {
            const label = getAccountLabel(other);
            labels.set(label, (labels.get(label) ?? 0) + 1);
        }
        return Array.from(labels);
    });

    let loading: BidType|null = $state(null);
    // An old bid only counts for the total, pressing a button loads it again first
    const loaded = $derived(cards.filter(({bid, isOld}) => bid && !isOld).length);
    const requests = $derived(cards.length - loaded);
    const oldest = $derived(Math.min(...cards.map(({isOld, loadedAt}) => isOld && loadedAt ? loadedAt : Infinity)));
    function getTotal(type: BidType): string|null {
        const amounts = cards.map(({bid}) => bid);
        const currency = amounts[0]?.currency;
        return amounts.every(bid => bid !== null && bid.currency === currency)
            ? formatCardsPrice(amounts.reduce((sum, bid) => sum + getBidPrice(bid!, type), 0) / 100, cards.length, currency)
            : null;
    }
    function getUrl(): string {
        const result = new URL(url);
        const names = result.searchParams.getAll("items[]");
        const quantities = result.searchParams.getAll("qty[]");
        result.searchParams.delete("qty[]");
        for (const [i, name] of names.entries()) {
            result.searchParams.append("qty[]", orders?.had(name) ? "0" : quantities[i] ?? "1");
        }
        return result.href;
    }

    $effect(() => {
        const found = cards.map(({marketHash, listing}) => listing ? (listing.price ?? 0) / 100 : prices.get(marketHash) ?? 0).filter(price => price > 0);
        // The plus is for cards nobody sells right now
        total.data = found.length > 0
            ? ` (${formatCardsPrice(found.reduce((sum, price) => sum + price, 0), found.length, undefined, found.length < cards.length)})`
            : "";
        link.href = cards.length < allCards.length ? getUrl() : url;
        link.style.display = cards.length > 0 ? "" : "none";
    });

    $effect(() => {
        assets.then(list => {
            prices = new Map(list?.map(({strHash, strMinSellSubtotal}) => [strHash, Price.parseFromString(strMinSellSubtotal)?.value ?? 0]));
        }).catch(e => console.error(e));
    });

    onMount(() => {
        let isLoaded = false;
        ordersLoaded.finally(() => isLoaded = true);
        const onclick = async(event: MouseEvent) => {
            if (!isLoaded) { // it could still have cards with a buy order
                event.preventDefault();
                await ordersLoaded;
                await tick();
                if (cards.length > 0) {
                    window.location.href = link.href;
                }
            }
        };
        link.addEventListener("click", onclick);
        return () => link.removeEventListener("click", onclick);
    });

    const error = $derived(cards.find(card => card.error && (!card.bid || card.isOld))?.error);

    async function handleClick(type: BidType): Promise<void> {
        loading = type;
        try {
            await ordersLoaded;
            await bids.loadFresh(cards);
        } finally {
            loading = null;
        }
        if (cards.length > 0 && loaded === cards.length) {
            window.location.href = getUrl() + BidHashes[type];
        }
    }
</script>


{#await statusPromise then status}
    {#if status !== "closed"}
        {#each cards.length > 0 ? ["lowest", "above"] as const : [] as type (type)}
            {@const details = [getTotal(type), requests > 0 ? `${requests} ${requests === 1 ? "request" : "requests"}` : null].filter(Boolean).join(", ")}
            <button type="button"
                    class="btn_grey_grey btn_medium"
                    disabled={loading !== null}
                    title="Opens Steam's order page with a bid for each card"
                    onclick={() => handleClick(type)}>
                <span>
                    {#if loading === type && loaded < cards.length}
                        Loading bids, {loaded + 1} of {cards.length}
                    {:else}
                        {type === "above" ? "Bid Lowest+" : "Bid Lowest"} on {cards.length} {cards.length === 1 ? "card" : "cards"}{details ? ` (${details})` : ""}
                    {/if}
                </span>
            </button>
        {/each}
        {#if cards.length > 0}
            <span class="note">{oldest < Infinity && getTotal("lowest") !== null ? `Bids loaded ${formatAge(oldest, bids.now)}. ` : ""}Bid Lowest+ adds {formatStep().slice(1)}.</span>
        {/if}
        {#each competing as [label, count] (label)}
            <span class="note competing">
                {label} had a buy order for {count} of these cards.
            </span>
        {/each}
        {#if ordered > 0}
            <span class="note">
                {#if cards.length + ended === 0}
                    You have a buy order for every remaining card.
                {:else if cards.length === 0}
                    You have a buy order for {ordered} remaining {ordered === 1 ? "card" : "cards"}.
                {:else}
                    Leaves out {ordered} {ordered === 1 ? "card" : "cards"} you have a buy order for.
                {/if}
            </span>
        {/if}
        {#if ended > 0}
            <span class="note">
                {ended === 1 ? "A buy order was" : `${ended} buy orders were`} filled or cancelled. Reload this page to update.
            </span>
        {/if}
        {#if error}
            <span class="error" role="alert">{error}</span>
        {/if}
    {/if}
{/await}


<style>
    button {
        margin-left: 6px;
    }

    .note {
        display: block;
        margin: 6px;
        font-size: 12px;
    }

    .error {
        font-size: 12px;
    }
</style>
