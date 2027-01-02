<script lang="ts">
    import {getAccountLabel} from "@Content/Modules/Market/CraftablePacks";
    import {BidHashes, formatStep, getBidPrice, type BidChoice} from "@Content/Modules/Market/bidPrice";
    import getSmartBid, {isBuyingNow} from "@Content/Modules/Market/smartBid";
    import {getSalesRates, type GetSalesRate} from "@Content/Modules/Market/marketSpeed";
    import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
    import {formatCardsPrice} from "@Content/Modules/Market/packPrice";
    import {formatAge} from "@Content/Modules/Market/age";
    import Price from "@Content/Modules/Currency/Price";
    import type {TMarketSearchAsset} from "@Content/Modules/Market/MarketSearch";
    import type GameOrders from "@Content/Features/Community/GameCard/GameOrders.svelte";
    import type CardBids from "@Content/Features/Community/GameCard/CardBids.svelte";
    import type {CardBid} from "@Content/Features/Community/GameCard/CardBids.svelte";
    import type CardMenu from "@Content/Features/Community/GameCard/CardMenu.svelte";
    import {onMount, tick} from "svelte";
    import type {GameMarketStatus} from "@Content/Features/Community/GameCard/FCardMarketLinks";

    interface Props {
        link: HTMLAnchorElement, // Steam's own, to buy the remaining cards
        hashes: string[],
        assets: Promise<TMarketSearchAsset[]|null>,
        bids: CardBids,
        orders: GameOrders|null,
        ordersLoaded: Promise<void>, // also when it failed
        status: Promise<GameMarketStatus>,
        menu: CardMenu|null // for the other two bids, they're next to the button when there's none
    }

    let { link, hashes, assets, bids, orders, ordersLoaded, status: statusPromise, menu }: Props = $props();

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

    let loading: BidChoice|null = $state(null);
    let foreign: string|null = $state(null); // the currency Steam's answer was in, when it isn't the user's
    // An old bid only counts for the total, pressing a button loads it again first
    const requests = $derived(cards.filter(card => !bids.isForOrder(card)).length);
    const waiting = $derived(cards.filter(card => card.loading).length);

    let getRate: GetSalesRate|null = $state.raw(null); // how often each card sells, from what's saved
    const smart = $derived.by(() => {
        const rate = getRate;
        return rate && cards.every(({bid}) => bid !== null)
            ? new Map(cards.map(({marketHash, bid}) => [marketHash, getSmartBid(bid!, rate(marketHash))]))
            : null;
    });
    const smartNote = $derived.by(() => {
        const all = Array.from(smart?.values() ?? []);
        const raised = all.filter(({type}) => type === "above").length;
        const bought = all.filter(({buysNow}) => buysNow).length;
        return [
            raised > 0 ? `Adds ${formatStep().slice(1)} on ${raised} ${raised === 1 ? "card with a long queue" : "cards with long queues"}.` : "",
            bought > 0 ? `Buys ${bought} ${bought === 1 ? "card" : "cards"} right away.` : ""
        ].filter(Boolean).join(" ");
    });
    const oldest = $derived(Math.min(...cards.map(({isOld, loadedAt}) => isOld && loadedAt ? loadedAt : Infinity)));
    function getPrice({marketHash, bid}: CardBid, type: BidChoice): number {
        const price = type === "smart" ? smart!.get(marketHash)!.price : getBidPrice(bid!, type);
        return isBuyingNow(bid!, price) ? bid!.lowestListing : price;
    }

    function getTotal(type: BidChoice): number|null {
        const currency = cards[0]?.bid?.currency;
        return cards.every(({bid}) => bid !== null && bid.currency === currency) && (type !== "smart" || smart)
            ? cards.reduce((sum, card) => sum + getPrice(card, type), 0) / 100
            : null;
    }

    function getDetails(type: BidChoice): string {
        const amount = getTotal(type);
        const currency = cards[0]?.bid?.currency;
        const details = [
            amount === null ? "" : type === "smart" ? formatCardsPrice(amount, cards.length, currency) : new Price(amount, currency).toString(),
            requests > 0 ? `${requests} ${requests === 1 ? "request" : "requests"}` : ""
        ].filter(Boolean).join(", ");
        return details ? ` (${details})` : "";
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

    $effect(() => {
        void bids.now; // also after something was loaded
        getSalesRates(753).then(rates => getRate = rates).catch(e => console.error(e));
    });

    onMount(() => {
        const timer = setInterval(() => bids.tick(), 60 * 1000);
        return () => clearInterval(timer);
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

    const Others = ["lowest", "above"] as const;
    const getLabel = (type: BidChoice) => `${type === "above" ? "Bid Lowest+" : "Bid Lowest"}${getDetails(type)}`;
    let isClosed: boolean = $state(true); // until it's known

    $effect(() => {
        statusPromise.then(status => isClosed = status === "closed");
    });

    onMount(() => menu?.add(0, () => isClosed || cards.length === 0 || loading !== null
        ? []
        : Others.map(type => ({text: getLabel(type), run: () => handleClick(type)}))));

    const error = $derived(foreign
        ? `Steam gave these bids in ${foreign}, your wallet is in ${CurrencyManager.storeCurrency}. Turn off your VPN if it's on, then try again.`
        : cards.find(card => card.error)?.error);

    async function handleClick(type: BidChoice): Promise<void> {
        loading = type;
        foreign = null;
        let isReady = false;
        try {
            await ordersLoaded;
            isReady = await bids.loadForOrder(cards);
        } finally {
            loading = null;
        }
        foreign = cards.find(({bid}) => bid && bid.currency !== CurrencyManager.storeCurrency)?.bid?.currency ?? null;
        if (cards.length > 0 && isReady && foreign === null) {
            window.location.href = getUrl() + BidHashes[type];
        }
    }
</script>


{#await statusPromise then status}
    {#if status !== "closed"}
        {#if cards.length > 0}
            <button type="button"
                    class="btn_blue_steamui btn_medium"
                    disabled={loading !== null}
                    title="Opens Steam's order page with a bid for each card"
                    onclick={() => handleClick("smart")}>
                <span>
                    {#if loading !== null && waiting > 0}
                        Loading bids, {waiting} left
                    {:else}
                        Smart bid on {cards.length} {cards.length === 1 ? "card" : "cards"}{getDetails("smart")}
                    {/if}
                </span>
            </button>
            {#if smartNote || (oldest < Infinity && getTotal("lowest") !== null)}
                <span class="note">{oldest < Infinity && getTotal("lowest") !== null ? `Bids loaded ${formatAge(oldest, bids.now)}. ` : ""}{smartNote}</span>
            {/if}
            {#if !menu}
                <div class="others">
                    {#each Others as type (type)}
                        <button type="button"
                                class="btn_grey_grey btn_small_thin"
                                disabled={loading !== null}
                                title="Opens Steam's order page with a bid for each card"
                                onclick={() => handleClick(type)}>
                            <span>{getLabel(type)}</span>
                        </button>
                    {/each}
                </div>
            {/if}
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

    .others {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        margin: 6px;

        & button {
            margin-left: 0;
        }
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
