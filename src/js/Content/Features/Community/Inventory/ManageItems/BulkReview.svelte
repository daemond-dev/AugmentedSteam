<script lang="ts">
    import type {InventoryItem} from "@Background/Modules/Inventory/_types";
    import InventoryApiFacade from "@Content/Facades/InventoryApiFacade";
    import SteamFacade from "@Content/Facades/SteamFacade";
    import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
    import Price from "@Content/Modules/Currency/Price";
    import ItemActions, {GemDelay, SellDelay} from "@Content/Modules/Market/ItemActions";
    import ItemPrices, {type ItemPriceMap} from "@Content/Modules/Market/ItemPrices";
    import MarketBids, {type TMarketBid} from "@Content/Modules/Market/MarketBids";
    import RefusedError from "@Content/Modules/Market/RefusedError";
    import {RateLimitError} from "@Content/Modules/Market/SteamQueue";
    import type UserInterface from "@Content/Modules/User/UserInterface";
    import {
        countSelected, getSelectedItems, type BulkAction, type Job, type SelectedItem, type Selection
    } from "@Content/Features/Community/Inventory/ManageItems/bulk";
    import Settings from "@Core/Storage/Settings.svelte";
    import {onDestroy, onMount} from "svelte";

    interface Quote {
        received: number, // in hundredths, or gems
        paid: number
    }

    interface Props {
        user: UserInterface,
        action: BulkAction,
        items: InventoryItem[],
        selection: Selection,
        setSizes: Map<number, number>,
        prices: ItemPriceMap,
        isBusy: boolean,
        onprices: (prices: ItemPriceMap) => void,
        oncopies: (hash: string, copies: number) => void,
        ondone: (job: Job) => void,
        onback: () => void
    }

    let {
        user, action, items, selection, setSizes, prices, isBusy = $bindable(), onprices, oncopies, ondone, onback
    }: Props = $props();

    // Same setting as the Quick Sell button
    const difference = Math.round(Number(Settings.quickinv_diff) * 100) || 0;

    let priceBy: "listing"|"bid" = $state("listing");
    let bids: Record<string, TMarketBid> = $state.raw({});
    let gemValues: Record<string, number> = $state.raw({});
    let quotes: Map<number, Quote> = $state.raw(new Map()); // by what a buyer should pay
    let hasWallet: boolean = $state(true);

    let task: "load"|"run"|null = $state(null);
    let abort: AbortController|null = null;
    let progress: string|null = $state(null);
    let error: string|null = $state(null);

    let doneCopies: number = $state(0);
    let doneValue: number = $state(0);
    let unconfirmed: number = $state(0);

    const selected = $derived(getSelectedItems(items, selection, action));
    const copies = $derived(selected.reduce((sum, line) => sum + line.copies, 0));
    const unusable = $derived(countSelected(items, selection) - copies);
    const needsRefresh = $derived(action === "gems" && items.some(({gemAppid}) => gemAppid === undefined));

    /** What a buyer should pay in hundredths, null when there's nothing to go by, undefined when it isn't loaded */
    function getTarget({hash}: InventoryItem): number|null|undefined {
        if (priceBy === "listing") {
            const price = prices[hash];
            return price ? Math.max(1, Math.round(price * 100) + difference) : price;
        }
        const bid = bids[hash];
        return bid ? bid.amount || null : undefined;
    }

    function getQuote(item: InventoryItem): Quote|null|undefined {
        if (action === "gems") {
            const value = gemValues[item.hash];
            return value === undefined ? undefined : value > 0 ? {received: value, paid: 0} : null;
        }
        const target = getTarget(item);
        return typeof target === "number" ? quotes.get(target) : target;
    }

    const lines = $derived(selected.map(line => ({...line, quote: getQuote(line.item)})));
    const ready = $derived(lines.filter((line): line is SelectedItem & {quote: Quote} => Boolean(line.quote)));
    const readyCopies = $derived(ready.reduce((sum, line) => sum + line.copies, 0));
    const readyValue = $derived(ready.reduce((sum, line) => sum + line.quote.received * line.copies, 0));
    const readyPaid = $derived(ready.reduce((sum, line) => sum + line.quote.paid * line.copies, 0));

    const toLoad = $derived(selected
        .filter(({item}) => (action === "gems" ? gemValues[item.hash] : getTarget(item)) === undefined)
        .map(({item}) => item));
    const requests = $derived(action === "sell" && priceBy === "listing"
        ? ItemPrices.estimateRequests(toLoad, setSizes)
        : toLoad.length);

    $effect(() => {
        if (action !== "sell") {
            return;
        }
        const targets = new Set(selected.map(({item}) => getTarget(item)).filter(target => typeof target === "number"));
        const missing = Array.from(targets).filter(target => !quotes.has(target));
        if (missing.length > 0 && hasWallet) {
            loadQuotes(missing).catch(e => {
                console.error(e);
                hasWallet = false;
            });
        }
    });

    async function loadQuotes(targets: number[]): Promise<void> {
        const result = await SteamFacade.getListingPrices(targets);
        if (!result || result.currency !== CurrencyManager.getCurrencyInfo(CurrencyManager.storeCurrency).id) {
            hasWallet = false;
            return;
        }
        quotes = new Map([...quotes, ...targets.map((target, i) => [target, result.prices[i]!] as const)]);
    }

    function format(value: number): string {
        return action === "gems"
            ? `${value.toLocaleString("en-US")} ${value === 1 ? "gem" : "gems"}`
            : new Price(value / 100).toString();
    }

    function formatDuration(count: number): string {
        const seconds = Math.ceil(count * (action === "gems" ? GemDelay : SellDelay) / 1000);
        const minutes = Math.round(seconds / 60);
        return seconds < 90
            ? `${seconds} ${seconds === 1 ? "second" : "seconds"}`
            : `${minutes} ${minutes === 1 ? "minute" : "minutes"}`;
    }

    function getErrorMessage(e: unknown, name: string|null): string {
        if (e instanceof RateLimitError) {
            return e.message;
        }
        if (name === null) {
            return `Couldn't load all ${action === "gems" ? "gem values" : "prices"}. Wait a minute, then try again.`;
        }
        if (e instanceof RefusedError) {
            return `Steam refused ${name}. Its reason was "${e.message}"`;
        }
        return action === "gems"
            ? `Steam's reply about ${name} didn't arrive, it may be gems already. Go back and press Refresh before you try again.`
            : `Steam's reply about ${name} didn't arrive, it may be up for sale already. Go back and press Refresh before you try again.`;
    }

    async function perform(kind: "load"|"run", work: (signal: AbortSignal) => Promise<void>): Promise<void> {
        if (task) {
            return;
        }
        const controller = new AbortController();
        abort = controller;
        task = kind;
        isBusy = true;
        error = null;
        currentName = null;
        try {
            await work(controller.signal);
        } catch (e) {
            // A request that was sent before Stop can still fail, that has to be shown
            if (!(e instanceof DOMException && e.name === "AbortError")) {
                console.error(e);
                error = getErrorMessage(e, currentName);
            }
        } finally {
            progress = null;
            abort = null;
            task = null;
            isBusy = false;
        }
    }

    let currentName: string|null = null;

    function load(): Promise<void> {
        const missing = toLoad;
        return perform("load", async signal => {
            if (action === "sell" && priceBy === "listing") {
                try {
                    await ItemPrices.load(missing, setSizes, signal, (request, of) => {
                        progress = `Loading prices, request ${request} of ${Math.max(request, of)}`;
                    });
                } finally {
                    onprices(await ItemPrices.getSaved());
                }
                return;
            }

            for (const [i, item] of missing.entries()) {
                signal.throwIfAborted();
                progress = `Loading ${action === "gems" ? "gem values" : "bids"}, request ${i + 1} of ${missing.length}`;
                if (action === "gems") {
                    gemValues = {...gemValues, [item.hash]: await ItemActions.loadGemValue(user, item, signal)};
                } else {
                    const bid = await MarketBids.getSavedOrFetch(753, item.hash, async () => signal.throwIfAborted());
                    if (bid.currency !== CurrencyManager.storeCurrency) {
                        throw new Error(`The bid isn't in ${CurrencyManager.storeCurrency}`);
                    }
                    bids = {...bids, [item.hash]: bid};
                }
            }
        });
    }

    function run(): Promise<void> {
        // What's on screen now is what gets sent, prices that expire on the way don't change it
        const jobs: Job[] = ready.flatMap(({item, assets, copies, quote}) =>
            assets.slice(0, copies).map(({id}) => ({item, assetId: id, value: quote.received})));

        doneCopies = 0;
        doneValue = 0;
        unconfirmed = 0;

        return perform("run", async signal => {
            for (const [i, job] of jobs.entries()) {
                signal.throwIfAborted();
                currentName = job.item.name;
                progress = action === "gems"
                    ? `Turning ${i + 1} of ${jobs.length} into gems, ${job.item.name}`
                    : `Putting ${i + 1} of ${jobs.length} up for sale, ${job.item.name}`;

                if (action === "gems") {
                    await ItemActions.turnIntoGems(user, job.item, job.assetId, job.value, signal);
                } else if (await ItemActions.sell(user, job.assetId, job.value, signal)) {
                    unconfirmed++;
                }

                doneCopies++;
                doneValue += job.value;
                ondone(job);
                // Only a saved copy of the list, Steam did its part already
                await InventoryApiFacade.removeAsset(user.steamId, job.assetId).catch(e => console.error(e));
            }
        });
    }

    onMount(async () => {
        try {
            [bids, gemValues] = await Promise.all([MarketBids.getAllSaved(753), ItemActions.getSavedGemValues()]);
            bids = Object.fromEntries(Object.entries(bids).filter(([, bid]) => bid.currency === CurrencyManager.storeCurrency));
        } catch (e) {
            console.error(e); // they can be loaded again
        }
    });

    onDestroy(() => abort?.abort());
</script>


<div class="bar">
    <button type="button" class="btn_grey_grey btn_medium" class:btn_disabled={task !== null} disabled={task !== null} onclick={onback}>
        <span>Back to items</span>
    </button>
    <h2>{action === "gems" ? "Turn into gems" : "Put up for sale"}</h2>
</div>

{#if action === "sell"}
    <fieldset disabled={task !== null}>
        <legend>Price</legend>
        <label>
            <input type="radio" value="listing" bind:group={priceBy}>
            {#if difference === 0}
                Lowest price on the market
            {:else}
                {new Price(Math.abs(difference) / 100).toString()} {difference < 0 ? "below" : "above"} the lowest price on the market
            {/if}
        </label>
        <label>
            <input type="radio" value="bid" bind:group={priceBy}>
            Highest bid, sells right away if the bid is still there
        </label>
    </fieldset>
{/if}

{#if doneCopies > 0}
    <div class="done" role="status">
        {#if action === "gems"}
            Turned {doneCopies} {doneCopies === 1 ? "item" : "items"} into {format(doneValue)}.
        {:else}
            Put {doneCopies} {doneCopies === 1 ? "item" : "items"} up for sale. You receive {format(doneValue)} when {doneCopies === 1 ? "it sells" : "they all sell"}.
            {#if unconfirmed > 0}
                Confirm {doneCopies === 1 ? "it" : unconfirmed === doneCopies ? "them" : `${unconfirmed} of them`} in the Steam mobile app or by email. See <a href="https://steamcommunity.com/market/" target="_blank">your listings</a>.
            {/if}
        {/if}
        {#if task === null && copies > 0}
            {copies} {copies === 1 ? "item is" : "items are"} left.
        {/if}
    </div>
{/if}

{#if error}
    <div class="error" role="alert">{error}</div>
{/if}

{#if action === "sell" && !hasWallet}
    <div class="error" role="alert">Couldn't read the currency of your Steam Wallet. Reload this page, then try again.</div>
{/if}

{#if needsRefresh}
    <p>Some items were loaded by an older version. Go back and press Refresh to see which ones can be turned into gems.</p>
{:else if unusable > 0}
    <p>{unusable} of the selected items can't be {action === "gems" ? "turned into gems" : "sold on the market"} and {unusable === 1 ? "is" : "are"} left out.</p>
{/if}

{#if lines.length > 0}
    <table>
        <thead>
            <tr>
                <th>Item</th>
                <th class="number">Copies</th>
                {#if action === "sell"}<th class="number">Buyer pays</th>{/if}
                <th class="number">You receive</th>
                <th class="number">Total</th>
                <th class="remove"></th>
            </tr>
        </thead>
        <tbody>
            {#each lines as {item, copies, assets, quote} (item.hash)}
                <tr>
                    <td>{item.name} <span>{item.game}</span></td>
                    <td class="number">
                        <input type="number" min="1" max={assets.length} value={copies} disabled={task !== null}
                               aria-label="Copies of {item.name}"
                               onchange={e => {
                                   const value = Math.floor(e.currentTarget.valueAsNumber);
                                   const valid = Number.isFinite(value) ? Math.min(Math.max(value, 1), assets.length) : copies;
                                   e.currentTarget.value = String(valid);
                                   oncopies(item.hash, valid);
                               }}>
                    </td>
                    {#if quote}
                        {#if action === "sell"}<td class="number">{format(quote.paid)}</td>{/if}
                        <td class="number">{format(quote.received)}</td>
                        <td class="number">{format(quote.received * copies)}</td>
                    {:else}
                        <td class="number" colspan={action === "sell" ? 3 : 2}>
                            <span>
                                {#if quote === undefined}
                                    Not loaded
                                {:else if action === "gems"}
                                    Worth no gems, left out
                                {:else}
                                    {priceBy === "bid" ? "No bids" : "None for sale"}, left out
                                {/if}
                            </span>
                        </td>
                    {/if}
                    <td class="remove">
                        <button type="button" disabled={task !== null} aria-label="Remove {item.name}" onclick={() => oncopies(item.hash, 0)}>Remove</button>
                    </td>
                </tr>
            {/each}
        </tbody>
    </table>
{:else if doneCopies === 0}
    <p>Nothing here can be {action === "gems" ? "turned into gems" : "sold"}. Go back and select other items.</p>
{/if}

{#if lines.length > 0 || task}
    <div class="confirm">
        {#if task === null && ready.length > 0}
            <div>
                <strong>{format(readyValue)}</strong> for {readyCopies} {readyCopies === 1 ? "item" : "items"}.
                {#if action === "sell"}
                    Buyers pay {format(readyPaid)}, Steam keeps the difference. Prices can be up to an hour old.
                {:else}
                    You can't turn gems back into items.
                {/if}
                This sends Steam {readyCopies} {readyCopies === 1 ? "request" : "requests"} and takes about {formatDuration(readyCopies)}. Keep this panel open until it's done.
            </div>
        {/if}
        <div class="bar">
            {#if task}
                <button type="button" class="btn_grey_grey btn_medium" onclick={() => { abort?.abort(); progress = "Stopping"; }}><span>Stop</span></button>
                <span role="status">{progress}</span>
            {:else}
                {#if toLoad.length > 0}
                    <button type="button" class="btn_darkblue_white_innerfade btn_medium" onclick={load}>
                        <span>Load {action === "gems" ? "gem values" : priceBy === "bid" ? "bids" : "prices"} ({action === "sell" && priceBy === "listing" ? "about " : ""}{requests} {requests === 1 ? "request" : "requests"})</span>
                    </button>
                {/if}
                {#if ready.length > 0}
                    <button type="button" class="btn_green_white_innerfade btn_medium" onclick={run}>
                        <span>{action === "gems" ? "Turn" : "Put"} {readyCopies} {readyCopies === 1 ? "item" : "items"} {action === "gems" ? "into gems" : "up for sale"}</span>
                    </button>
                {/if}
            {/if}
        </div>
    </div>
{/if}


<style>
    .bar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px 16px;
    }

    h2 {
        margin: 0;
        color: #ffffff;
        font-size: 18px;
        font-weight: normal;
    }

    fieldset {
        display: flex;
        flex-wrap: wrap;
        gap: 6px 24px;
        margin: 16px 0;
        padding: 0;
        border: 0;
    }

    legend {
        margin-bottom: 6px;
        color: #ffffff;
    }

    label {
        display: flex;
        align-items: center;
        gap: 6px;
    }

    p {
        margin: 12px 0;
    }

    a {
        color: #66c0f4;
        text-decoration: underline;
    }

    .done, .error {
        margin: 12px 0;
        padding: 10px;
        border-left: 3px solid #a4d007;
        background: #1b1d22;
        color: #dfe3e6;
    }

    .error {
        border-color: #ff7b7b;
        color: #ffb3b3;
    }

    table {
        width: 100%;
        margin: 12px 0;
        border-collapse: collapse;
        table-layout: fixed;
        color: #dfe3e6;
    }

    th, td {
        padding: 5px 8px;
        text-align: left;
    }

    th {
        color: #acb2b8;
        font-weight: normal;
    }

    tbody tr {
        border-top: 1px solid #32363f;
    }

    td span {
        color: #acb2b8;
    }

    .number {
        width: 100px;
        text-align: right;
    }

    .remove {
        width: 70px;
        text-align: right;
    }

    .remove button {
        padding: 0;
        border: 0;
        background: none;
        color: #66c0f4;
        font: inherit;
        text-decoration: underline;
        cursor: pointer;

        &:disabled {
            visibility: hidden;
        }
    }

    input[type="number"] {
        width: 60px;
        padding: 3px 6px;
        border: 1px solid #000000;
        border-radius: 3px;
        background: #1b1d22;
        color: #dfe3e6;
        font: inherit;
        text-align: right;
    }

    .confirm {
        position: sticky;
        bottom: 0;
        display: flex;
        flex-direction: column;
        gap: 10px;
        padding: 12px;
        border-top: 1px solid #1a9fff;
        background: #1b1d22;
    }

    strong {
        color: #ffffff;
        font-size: 18px;
    }
</style>
