<script lang="ts">
    import Price from "@Content/Modules/Currency/Price";
    import {OrdersChanged} from "@Content/Features/Community/Market/FBuyOrders";
    import {formatAge, isOld} from "@Content/Modules/Market/age";
    import BuyOrders, {type TBuyOrder} from "@Content/Modules/Market/BuyOrders";
    import {getLoadError} from "@Content/Modules/Market/loadError";
    import {checkOrders, isPackHash, type CheckedOrder, type CheckedOrders} from "@Content/Modules/Market/orderCheck";
    import {formatPackPrice} from "@Content/Modules/Market/packPrice";
    import type {BookItem} from "@Content/Modules/Market/loadBooks";
    import CheckButton from "@Content/Features/Community/Market/Components/CheckButton.svelte";
    import {onMount} from "svelte";

    const AgeInterval = 60 * 1000;

    interface Props {
        steamId: string,
        onchecked: (orders: CheckedOrder[]|null) => void
    }

    let { steamId, onchecked }: Props = $props();

    let node = $state() as HTMLElement;
    let checked: CheckedOrders|null = $state.raw(null);
    let loadedAt: number|null = $state(null); // of the list of orders
    let isReady: boolean = $state(false);
    let isLoading: boolean = $state(false);
    let error: string|null = $state(null);
    let now: number = $state(Date.now());

    const orders = $derived.by((): CheckedOrder[] => checked?.orders ?? []);
    const found = $derived(orders.filter(({check, owned}) =>
        check.isClosed || check.outbid !== null || check.loss || check.gems || owned > 0
    ));
    const totals = $derived.by(() => {
        const sums: Map<string, number> = new Map();
        for (const {order: {price, quantity, currency}} of orders) {
            sums.set(currency, (sums.get(currency) ?? 0) + price * quantity);
        }
        return Array.from(sums, ([currency, amount]) => new Price(amount / 100, currency).toString()).join(" and ");
    });
    const highest = $derived(orders.filter(({check, bid}) => check.isHighest && !isOld(bid?.loadedAt, now)).length);
    const wasHighest = $derived(orders.filter(({check, bid}) => check.isHighest && isOld(bid?.loadedAt, now)).length);
    const outdated = $derived.by((): BookItem[] => orders
        .filter(({check, bid}) => !check.isClosed && (check.isHighest === null || isOld(bid?.loadedAt, now)))
        .map(({order}) => order));
    const unknown = $derived(orders.filter(({check}) => check.isHighest === null && !check.isClosed).length);

    export function isConnected(): boolean {
        return node?.isConnected ?? true; // not set until the first render
    }

    function format(amount: number, {currency, marketHash}: Pick<TBuyOrder, "currency"|"marketHash">): string {
        return isPackHash(marketHash) ? formatPackPrice(amount / 100, currency) : new Price(amount / 100, currency).toString();
    }

    function getUrl({appid, marketHash}: TBuyOrder): string {
        return `https://steamcommunity.com/market/listings/${appid}/${encodeURIComponent(marketHash)}`;
    }

    function getName({appid, marketHash}: TBuyOrder): string {
        return appid === 753 ? marketHash.replace(/^\d+-/, "") : marketHash;
    }

    function getBidAge({bid}: CheckedOrder): string {
        return bid && isOld(bid.loadedAt, now) ? ` Bid loaded ${formatAge(bid.loadedAt, now)}.` : "";
    }

    /** Sends nothing. What the page itself knows about the orders is saved before this is called again. */
    async function refresh(): Promise<void> {
        try {
            const list = await BuyOrders.getLatest(steamId);
            loadedAt = list ? await BuyOrders.getLoadedAt(steamId) : null;
            checked = list ? await checkOrders(steamId, list) : null;
            now = Date.now();
            onchecked(checked?.orders ?? null);
        } catch (e) {
            console.error(e);
            error = getLoadError(e, "Couldn't check the buy orders. Reload this page to try again.");
        }
    }

    async function load(): Promise<void> {
        isLoading = true;
        error = null;
        try {
            await BuyOrders.getSavedOrFetch(steamId);
        } catch (e) {
            console.error(e);
            error = getLoadError(e, "Couldn't load your buy orders. Wait a minute, then try again.");
        }
        isLoading = false;
        await refresh();
    }

    onMount(() => {
        const update = async() => {
            await refresh();
            isReady = true;
        };
        const onvisible = () => {
            if (document.visibilityState === "visible") {
                refresh();
            }
        };
        refresh();
        const timer = setTimeout(() => isReady = true, 2000); // without word from the page, there's nothing to wait for
        const ages = setInterval(onvisible, AgeInterval);
        window.addEventListener(OrdersChanged, update);
        document.addEventListener("visibilitychange", onvisible);
        return () => {
            clearTimeout(timer);
            clearInterval(ages);
            window.removeEventListener(OrdersChanged, update);
            document.removeEventListener("visibilitychange", onvisible);
        };
    });
</script>


<section bind:this={node} aria-labelledby="as-order-check" class="as-order-check">
    <h2 id="as-order-check">Buy order check</h2>
    {#if checked && orders.length === 0}
        <p>You have no active buy orders.</p>
    {:else if checked}
        <p>
            {orders.length.toLocaleString("en-US")} {orders.length === 1 ? "buy order adds" : "buy orders add"} up to {totals}.
            Steam allows buy orders for up to 10 times your wallet balance.
        </p>
        {#if found.length > 0}
            <ul>
                {#each found as item (item.order.id)}
                    {@const {order, check, owned} = item}
                    <li>
                        <div class="item">
                            <a href={getUrl(order)}>{getName(order)}</a>
                            <div>{order.quantity.toLocaleString("en-US")} at {format(order.price, order)}</div>
                        </div>
                        <div class="found">
                            {#if check.isClosed}
                                <div class="bad">Can't be filled. This item can no longer be bought or sold.</div>
                            {/if}
                            {#if check.loss}
                                <div class="bad">
                                    People usually pay {format(check.loss.usual, order)}.
                                    {check.loss.amount > 0 ? `After fees that's ${format(check.loss.amount, order)} less than this order pays.` : "After fees that's what this order pays."}
                                </div>
                            {/if}
                            {#if owned > 0}
                                <div class="bad">You already have {owned === 1 ? "this card" : `${owned.toLocaleString("en-US")} of this card`}.</div>
                            {/if}
                            {#if check.outbid !== null}
                                <div>Outbid by {format(check.outbid, order)}. The highest bid is {format(item.bid!.amount, order)}.{item.isOtherAccount ? " It may be from your other account." : ""}{getBidAge(item)}</div>
                            {/if}
                            {#if check.gems}
                                <div class="good">Turns into {check.gems.count.toLocaleString("en-US")} gems. They cost {format(check.gems.saved, order)} more in a Sack of Gems.</div>
                            {/if}
                        </div>
                    </li>
                {/each}
            </ul>
        {:else}
            <p>The saved prices show no problem with any of them.</p>
        {/if}
        <p class="note">
            {#if highest > 0}
                {highest.toLocaleString("en-US")} {highest === 1 ? "order is" : "orders are"} at the highest bid.
            {/if}
            {#if wasHighest > 0}
                {wasHighest.toLocaleString("en-US")} {wasHighest === 1 ? "order was" : "orders were"} at the highest bid when {wasHighest === 1 ? "that bid was" : "those bids were"} loaded, over an hour ago.
            {/if}
            {#if unknown > 0}
                The highest bid isn't known for {unknown.toLocaleString("en-US")} {unknown === 1 ? "order" : "orders"}.
            {/if}
            {#if checked.itemsLoadedAt === null}
                Cards you already have aren't marked. Load your items with "Manage items" in your inventory first.
            {:else if isOld(checked.itemsLoadedAt, now)}
                Your items were loaded {formatAge(checked.itemsLoadedAt, now)}.
            {/if}
        </p>
        <CheckButton what="bids" items={outdated} onupdate={refresh}/>
    {/if}
    {#if isReady && (!checked || (loadedAt !== null && isOld(loadedAt, now)))}
        <p>
            {checked ? `This list is from ${formatAge(loadedAt!, now)}.` : "Your buy orders aren't loaded."}
            <button type="button" onclick={load} disabled={isLoading} title="Sends Steam one request for every 50 buy orders.">
                {isLoading ? "Loading…" : "Load buy orders"}
            </button>
        </p>
    {/if}
    {#if error}
        <p class="bad" role="alert">{error}</p>
    {/if}
</section>


<style>
    section {
        margin: 12px 0;
        padding: 12px 16px;
        border-radius: 4px;
        background: rgba(0, 0, 0, 0.3);
        color: #c6d4df;
        font-size: 14px;
        line-height: 1.4;
    }

    h2 {
        margin: 0 0 6px;
        color: #fff;
        font-size: 16px;
        font-weight: 500;
    }

    p {
        margin: 0 0 8px;
    }

    p:last-child {
        margin-bottom: 0;
    }

    ul {
        margin: 0 0 8px;
        padding: 0;
        list-style: none;
    }

    li {
        display: flex;
        flex-wrap: wrap;
        gap: 2px 16px;
        padding: 8px 0;
        border-top: 1px solid rgba(255, 255, 255, 0.12);
    }

    .item {
        flex: 1 1 220px;
        overflow-wrap: anywhere;
    }

    .found {
        flex: 2 1 280px;
    }

    a {
        color: #66c0f4;

        &:hover {
            text-decoration: underline;
        }
    }

    .note {
        color: #acb2b8;
    }

    .bad {
        color: #ffb38a;
    }

    .good {
        color: #a4d007;
    }

    button {
        padding: 4px 10px;
        border: 0;
        border-radius: 2px;
        background: #3d4450;
        color: #fff;
        font: inherit;
        cursor: pointer;

        &:hover {
            background: #4b5463;
        }

        &:disabled {
            cursor: wait;
            opacity: 0.6;
        }
    }
</style>
