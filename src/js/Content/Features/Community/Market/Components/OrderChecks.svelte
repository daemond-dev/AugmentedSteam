<script lang="ts">
    import Price from "@Content/Modules/Currency/Price";
    import {OrdersChanged} from "@Content/Features/Community/Market/FBuyOrders";
    import {formatAge, formatChecked, isOld, isStale, ListAge} from "@Content/Modules/Market/age";
    import BuyOrders, {type TBuyOrder} from "@Content/Modules/Market/BuyOrders";
    import {getLoadError} from "@Content/Modules/Market/loadError";
    import {checkOrders, type CheckedOrder, type CheckedOrders} from "@Content/Modules/Market/orderCheck";
    import {getOverdue, type CheckItem} from "@Content/Features/Community/Market/checkItems";
    import getOrderStatus, {formatItemPrice, isFlagged} from "@Content/Features/Community/Market/orderStatus";
    import {getBookKey} from "@Content/Modules/Market/bookItem";
    import CheckButton from "@Content/Features/Community/Market/Components/CheckButton.svelte";
    import {holdPage} from "@Content/Modules/Context/pageHold";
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
    let shownKeys: Set<string> = $state.raw(new Set());
    let isReady: boolean = $state(false);
    let isLoading: boolean = $state(false);
    let error: string|null = $state(null);
    let now: number = $state(Date.now());

    const orders = $derived.by((): CheckedOrder[] => checked?.orders ?? []);
    // The rows on the page say it themselves
    const elsewhere = $derived(orders.filter(item => isFlagged(item) && !shownKeys.has(getBookKey(item.order))));
    const totals = $derived.by(() => {
        const sums: Map<string, number> = new Map();
        for (const {order: {price, quantity, currency}} of orders) {
            sums.set(currency, (sums.get(currency) ?? 0) + price * quantity);
        }
        return Array.from(sums, ([currency, amount]) => new Price(amount / 100, currency).toString()).join(" and ");
    });
    const outdated = $derived.by((): CheckItem[] => orders
        .filter(({check, bid}) => !check.isClosed && (check.isHighest === null || (bid && isStale(bid, now))))
        .map(({order, check, bid, outdatedBidAt}) => ({
            ...order,
            newerThan: outdatedBidAt ?? undefined,
            overdue: getOverdue(check.isHighest === null ? null : bid, now),
            isBeaten: check.outbid !== null
        })));
    const summary = $derived.by(() => {
        const count = (amount: number, what: string) => amount > 0 ? [`${amount.toLocaleString("en-US")} ${what}`] : [];
        const open = orders.filter(({check}) => !check.isClosed);
        const unchecked = open.filter(({bid}) => !bid).length;
        const states = [
            ...open.length === 0 ? []
                : [unchecked === open.length ? "none checked yet" : `${open.filter(({check}) => check.outbid !== null).length || "none"} outbid`],
            ...count(orders.length - open.length, "closed"),
            ...unchecked < open.length ? count(unchecked, "not checked") : []
        ];
        return [
            `${orders.length.toLocaleString("en-US")} ${orders.length === 1 ? "buy order" : "buy orders"}, ${states.join(", ")}.`,
            `Up to ${totals} in total.`,
            formatChecked(open.flatMap(({bid}) => bid ? [bid.loadedAt] : []), now)
        ].filter(Boolean).join(" ");
    });

    /** @param keys Of the orders with a row on the page, Steam's list has several pages */
    export function showRows(keys: string[]): void {
        if (keys.length !== shownKeys.size || keys.some(key => !shownKeys.has(key))) {
            shownKeys = new Set(keys);
        }
    }

    export function isConnected(): boolean {
        return node?.isConnected ?? true; // not set until the first render
    }

    function getUrl({appid, marketHash}: TBuyOrder): string {
        return `https://steamcommunity.com/market/listings/${appid}/${encodeURIComponent(marketHash)}`;
    }

    function getName({appid, marketHash}: TBuyOrder): string {
        return appid === 753 ? marketHash.replace(/^\d+-/, "") : marketHash;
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
        holdPage(refresh());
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
        <p>{summary}</p>
        {#if elsewhere.length > 0}
            <details>
                <summary>{elsewhere.length.toLocaleString("en-US")} to look at on other pages</summary>
                <ul>
                    {#each elsewhere as item (item.order.id)}
                        {@const {order} = item}
                        <li>
                            <div class="item">
                                <a href={getUrl(order)}>{getName(order)}</a>
                                <div>{order.quantity.toLocaleString("en-US")} at {formatItemPrice(order.price, order.marketHash, order.currency)}</div>
                            </div>
                            <div class="found">
                                {#each getOrderStatus(item, now) as {text, type} (text)}
                                    <div class={type}>{text}</div>
                                {/each}
                            </div>
                        </li>
                    {/each}
                </ul>
            </details>
        {/if}
        {#if checked.itemsLoadedAt === null}
            <p class="note">Load your inventory to see the cards you already have.</p>
        {:else if isOld(checked.itemsLoadedAt, now, ListAge)}
            <p class="note">Your inventory is from {formatAge(checked.itemsLoadedAt, now)}.</p>
        {/if}
        <CheckButton what="bids" items={outdated} onupdate={refresh}/>
    {/if}
    {#if isReady && (!checked || (loadedAt !== null && isOld(loadedAt, now)))}
        <p>
            {checked ? `This list is from ${formatAge(loadedAt!, now)}.` : "Your buy orders aren't loaded."}
            {#if !checked || isOld(loadedAt, now, ListAge)}
                <button type="button" onclick={load} disabled={isLoading}>
                    {isLoading ? "Loading…" : "Load buy orders (1 request for every 50)"}
                </button>
            {/if}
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

    details {
        margin: 0 0 8px;
    }

    summary {
        width: fit-content;
        cursor: pointer;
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
