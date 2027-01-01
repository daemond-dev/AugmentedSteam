<script lang="ts">
    import type {InventoryItem} from "@Background/Modules/Inventory/_types";
    import InventoryApiFacade from "@Content/Facades/InventoryApiFacade";
    import SteamFacade from "@Content/Facades/SteamFacade";
    import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
    import Price from "@Content/Modules/Currency/Price";
    import ItemActions, {GemDelay, SellDelay} from "@Content/Modules/Market/ItemActions";
    import {formatAge, isOld} from "@Content/Modules/Market/age";
    import {getCurrent, type CurrentItem} from "@Content/Modules/Market/bidPrice";
    import GemValues, {getGemRequests, resolveGemValues, type GemSource} from "@Content/Modules/Market/GemValues";
    import ItemPrices, {type ItemPriceMap} from "@Content/Modules/Market/ItemPrices";
    import MarketBids, {ItemNotFoundError, type KeptBid, type TMarketBid} from "@Content/Modules/Market/MarketBids";
    import OwnAccounts, {type OwnOrder} from "@Content/Modules/Market/OwnAccounts";
    import RefusedError from "@Content/Modules/Market/RefusedError";
    import SignedOutError from "@Content/Modules/Market/SignedOutError";
    import {BulkDelay, RateLimitError} from "@Content/Modules/Market/SteamQueue";
    import {getLoadError, getReloadMessage} from "@Content/Modules/Market/loadError";
    import type UserInterface from "@Content/Modules/User/UserInterface";
    import {
        countSelected, getSelectedItems, type BulkAction, type Job, type SelectedItem, type Selection
    } from "@Content/Features/Community/Inventory/ManageItems/bulk";
    import {HTTPError} from "@Core/Errors/Errors";
    import Settings from "@Core/Storage/Settings.svelte";
    import {onDestroy, onMount} from "svelte";

    const MaxGone = 3;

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
        isLoading: boolean, // the items themselves
        oncheck: () => Promise<void>, // loads the items again when some could be gone, fails with a message for the user
        onprices: (prices: ItemPriceMap) => void,
        oncopies: (hash: string, copies: number) => void,
        ongone: (job: Job) => void, // sold, used up, or Steam's reply is missing
        onback: () => void
    }

    let {
        user, action, items, selection, setSizes, prices, isBusy = $bindable(), isLoading, oncheck, onprices, oncopies, ongone, onback
    }: Props = $props();

    // The computer can sleep and a phone can pause a page halfway, prices are too old when it wakes up
    const MaxPause = 5 * 60 * 1000;

    // Same setting as the Quick Sell button
    const difference = Math.round(Number(Settings.quickinv_diff) * 100) || 0;
    const differencePrice = $derived(new Price(Math.abs(difference) / 100).toString());
    // The usual difference of 0.01 doesn't show in currencies without decimals, Steam rounds to the next price down
    const isDifferenceVisible = $derived(differencePrice !== new Price(0).toString());

    let priceBy: "listing"|"bid" = $state("listing");
    let bids: Record<string, TMarketBid> = $state.raw({});
    let outdatedBids: Record<string, number> = $state.raw({}); // when a bid was loaded that can't be there anymore
    let last: Record<string, CurrentItem<KeptBid>> = $state.raw({}); // can be months old, only to show with its age
    let ownOrders: ReadonlyMap<string, OwnOrder[]> = $state.raw(new Map());
    let gemValues: Record<string, number> = $state.raw({}); // asked for these items themselves
    let listGems: Record<string, number> = $state.raw({});
    let cardGems: Record<string, number> = $state.raw({});
    // Steam refused the value another card gave these, so they need their own
    let distrusted: ReadonlySet<string> = $state.raw(new Set());
    let quotes: Map<number, Quote> = $state.raw(new Map()); // by what a buyer should pay
    let hasWallet: boolean = $state(true);

    let task: "load"|"run"|null = $state(null);
    let abort: AbortController|null = null;
    let progress: string|null = $state(null);
    let error: string|null = $state(null);

    let isStopping: boolean = $state(false);
    let isSettling: boolean = $state(true);
    let settleTimer: ReturnType<typeof setTimeout>|undefined;
    let heading = $state() as HTMLElement;
    let refused: ReadonlySet<string> = $state.raw(new Set());

    let doneCopies: number = $state(0);
    let doneValue: number = $state(0);
    let unconfirmed: number = $state(0);

    // A refused copy may be up for sale already, so it's never tried again or replaced by another one
    const selected = $derived(getSelectedItems(items, selection, action).map(line => {
        const assets = line.assets.filter(({id}) => !refused.has(id));
        return {...line, assets, copies: Math.min(line.copies, assets.length)};
    }).filter(line => line.copies > 0));
    const copies = $derived(selected.reduce((sum, line) => sum + line.copies, 0));
    const unusable = $derived(countSelected(items, selection) - copies);
    const needsRefresh = $derived(action === "gems" && items.some(({gemAppid}) => gemAppid === undefined));

    // One request tells the gems of every card of a game with the same border
    const knownGems = $derived(resolveGemValues(items, gemValues, listGems, cardGems));

    function isInferred(hash: string): boolean {
        return knownGems.inferred.has(hash);
    }

    function getGems({hash}: InventoryItem): number|undefined {
        return isInferred(hash) && distrusted.has(hash) ? undefined : knownGems.values[hash];
    }

    /** What a buyer should pay in hundredths, null when there's nothing to go by, undefined when it isn't loaded */
    function getTarget({hash}: InventoryItem): number|null|undefined {
        if (priceBy === "listing") {
            const price = prices[hash];
            return price ? Math.max(1, Math.round(price * 100) + difference) : price;
        }
        const bid = bids[hash];
        return bid ? bid.amount || null : undefined;
    }

    /** What was known before, for an item that has to be loaded before it can be sold. Nothing is sold at this. */
    function getLastText({hash}: InventoryItem): string {
        const {bid, listing} = (action === "sell" ? last[hash] : undefined) ?? {};
        const now = Date.now();
        const known = priceBy === "bid"
            ? bid && {loadedAt: bid.loadedAt, text: bid.amount > 0 ? `Highest bid ${format(bid.amount)}` : "No bids"}
            : listing && {loadedAt: listing.loadedAt, text: listing.price === null ? "None for sale" : `Lowest listing ${format(listing.price)}`};
        return known && isOld(known.loadedAt, now) ? `${known.text}, ${formatAge(known.loadedAt!, now)}` : "Not loaded";
    }

    /** What can keep a sale to the highest bid from going the way it looks */
    function getBidNotes({hash}: InventoryItem, copies: number): string[] {
        const bid = action === "sell" && priceBy === "bid" ? bids[hash] : undefined;
        if (!bid) {
            return [];
        }
        const notes: string[] = [];
        const wanted = bid.bidSteps?.[0]?.[1];
        if (wanted !== undefined && wanted < copies) {
            notes.push(`Only ${wanted.toLocaleString("en-US")} wanted at this price.`);
        }
        // Nobody can sell to themselves. The user's other accounts can buy it.
        if (ownOrders.get(hash)?.some(order => order.steamId === user.steamId && order.price === bid.amount && order.currency === bid.currency)) {
            notes.push("The bid may be your own buy order.");
        }
        return notes;
    }

    function getQuote(item: InventoryItem): Quote|null|undefined {
        if (action === "gems") {
            const value = getGems(item);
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

    /** Steam didn't give this number for the item itself */
    function getGemSource({hash}: InventoryItem): GemSource|undefined {
        return action === "gems" ? knownGems.inferred.get(hash) : undefined;
    }

    const toLoad = $derived(selected
        .filter(({item}) => (action === "gems" ? getGems(item) : getTarget(item)) === undefined)
        .map(({item}) => item));

    function countGemRequests(missing: InventoryItem[]): number {
        const own = missing.filter(({hash}) => distrusted.has(hash));
        return own.length + getGemRequests(missing.filter(({hash}) => !distrusted.has(hash))).length;
    }

    const requests = $derived(action === "gems"
        ? countGemRequests(toLoad)
        : priceBy === "listing" ? ItemPrices.estimateRequests(toLoad, setSizes) : toLoad.length);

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
        if (e instanceof RateLimitError || e instanceof SignedOutError) {
            return e.message;
        }
        if (name === null) {
            return getLoadError(e, `Couldn't load all ${action === "gems" ? "gem values" : "prices"}. Wait a minute, then try again.`);
        }
        if (e instanceof RefusedError) {
            return `Steam refused ${name}. Its reason was "${e.message}" That copy is off the list until you go back to your items.`;
        }
        return `Steam's reply about ${name} didn't arrive, so it may be ${action === "gems" ? "gems" : "up for sale"} already. `
            + `That copy is off the list. ${getReloadMessage() ?? "Press Refresh to see if you still have it."}`;
    }

    async function perform(kind: "load"|"run", work: (signal: AbortSignal) => Promise<void>): Promise<void> {
        if (task || isLoading) {
            return;
        }
        const controller = new AbortController();
        abort = controller;
        task = kind;
        isBusy = true;
        isStopping = false;
        error = null;
        currentName = null;
        try {
            await work(controller.signal);
        } catch (e) {
            // A request that was sent before Stop can still fail, that has to be shown
            if (e instanceof OutdatedError) {
                error = e.message;
            } else if (!(e instanceof DOMException && e.name === "AbortError")) {
                console.error(e);
                error = getErrorMessage(e, currentName);
            }
        } finally {
            if (kind === "run" && action === "sell") {
                await readSaved().catch(e => console.error(e)); // the copies that are left go to the next bid
            }
            progress = null;
            abort = null;
            task = null;
            isBusy = false;
            isStopping = false;
            settle();
        }
    }

    /** A click that was meant for something else shouldn't sell anything */
    function settle(): void {
        isSettling = true;
        clearTimeout(settleTimer);
        settleTimer = setTimeout(() => isSettling = false, 1000);
    }

    export function stop(): void {
        abort?.abort();
        isStopping = true;
        progress = "Stopping";
    }

    class OutdatedError extends Error {}

    async function readSaved(): Promise<void> {
        const currency = CurrencyManager.storeCurrency;
        const [kept, keptPrices, missing, orders] = await Promise.all([
            MarketBids.getAllKept(753), ItemPrices.getKept(), MarketBids.getAllMissing(753), OwnAccounts.getOrders(user.steamId)
        ]);
        ownOrders = orders;
        const now = Date.now();
        const known = Array.from(new Set([...Object.keys(kept), ...Object.keys(keptPrices)]), hash =>
            ({hash, ...getCurrent(kept[hash], keptPrices[hash], currency)}));
        last = Object.fromEntries(known.map(({hash, ...item}) => [hash, item]));
        outdatedBids = Object.fromEntries(known.flatMap(({hash, outdatedBidAt}) => outdatedBidAt === null ? [] : [[hash, outdatedBidAt]]));
        bids = {
            // Steam has no market page with these names, so nobody bids on them
            ...Object.fromEntries(Array.from(missing, hash => [hash, {amount: 0, lowestListing: 0, currency}])),
            ...Object.fromEntries(known.flatMap(({hash, bid}) => bid && !isOld(bid.loadedAt, now) ? [[hash, bid]] : []))
        };
        ({saved: gemValues, listGems, cardGems} = await GemValues.getSaved());
    }

    /**
     * Steam didn't take a number of gems that wasn't asked for this item itself. Asks for its own, which is one request.
     * @returns Whether the number was what's wrong
     */
    async function loadOwnGems(job: Job, signal: AbortSignal): Promise<number|null> {
        distrusted = new Set([...distrusted, job.item.hash]);
        try {
            const value = await ItemActions.loadGemValue(user, job.item, signal);
            await readSaved();
            return value === job.value ? null : value;
        } catch (e) {
            console.error(e);
            return null;
        }
    }

    /** With a copy traded away or used for a badge, this could use up the last one */
    async function checkItems(jobs: Job[]): Promise<void> {
        const hashes = new Set(jobs.map(({item}) => item.hash));
        const before = selection;
        progress = "Checking that you still have these items";
        try {
            await oncheck();
        } catch (e) {
            throw new OutdatedError(e instanceof Error ? e.message : "");
        }
        if (Array.from(hashes).some(hash => selection.get(hash) !== before.get(hash))) {
            throw new OutdatedError("You don't have some of these items any more. Check the list, then try again.");
        }
    }

    /** Prices last an hour, the review can stay open for longer */
    async function checkPrices(jobs: Job[], oldPrices: ItemPriceMap): Promise<void> {
        const hashes = new Set(jobs.map(({item}) => item.hash));
        const oldBids = bids;
        const savedPrices = await ItemPrices.getSaved();
        await readSaved();
        onprices(savedPrices);

        const isOutdated = Array.from(hashes).some(hash => priceBy === "bid"
            ? bids[hash]?.amount !== oldBids[hash]?.amount
            : savedPrices[hash] !== oldPrices[hash]);
        if (isOutdated) {
            throw new OutdatedError("Some prices have changed or are more than an hour old. Check the list, then try again.");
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
                    await readSaved(); // a lower listing says that a bid is gone
                }
                return;
            }

            const outdated = "Your list has items Steam couldn't find. Press Refresh to update it, then try again.";
            let gone = 0;
            let goneInARow = 0;
            const total = action === "gems" ? countGemRequests(missing) : missing.length;
            let request = 0;
            for (const item of missing) {
                signal.throwIfAborted();
                if (action === "gems" && getGems(item) !== undefined) {
                    continue; // another card of its game told it
                }
                request++;
                progress = `Loading ${action === "gems" ? "gem values" : "bids"}, request ${request} of ${Math.max(request, total)}`;
                if (action === "gems") {
                    try {
                        gemValues = {...gemValues, [item.hash]: await ItemActions.loadGemValue(user, item, signal)};
                        goneInARow = 0;
                    } catch (e) {
                        if (!(e instanceof HTTPError) || e.code !== 400) {
                            throw e;
                        }
                        // What Steam answers for a copy the user no longer has. After several there's no use in asking for the rest.
                        gone++;
                        if (++goneInARow >= MaxGone) {
                            break;
                        }
                    }
                } else {
                    const currency = CurrencyManager.storeCurrency;
                    let bid: TMarketBid;
                    try {
                        bid = await MarketBids.getSavedOrFetch(753, item.hash, undefined, {
                            currency, newerThan: outdatedBids[item.hash], rememberMissing: true, delay: BulkDelay, signal
                        });
                    } catch (e) {
                        if (!(e instanceof ItemNotFoundError)) {
                            throw e;
                        }
                        bid = {amount: 0, lowestListing: 0, currency}; // one name shouldn't stop the others
                    }
                    if (bid.currency !== currency) {
                        throw new Error(`The bid isn't in ${currency}`);
                    }
                    bids = {...bids, [item.hash]: bid};
                }
            }
            if (gone > 0) {
                throw new OutdatedError(outdated);
            }
        });
    }

    async function run(): Promise<void> {
        if (task || isLoading || isSettling) {
            return;
        }

        // What's on screen now is what gets sent, prices that expire on the way don't change it
        const jobs: Job[] = ready.flatMap(({item, assets, copies, quote}) =>
            assets.slice(0, copies).map(({id}) => ({item, assetId: id, value: quote.received})));

        // The selection can have more copies than can be used, those shouldn't come back later
        for (const {item, copies} of ready) {
            oncopies(item.hash, copies);
        }

        // Until Steam took one copy at that value
        const guessed = new Map(ready.flatMap(({item}) => {
            const source = knownGems.inferred.get(item.hash);
            return source ? [[item.hash, source] as const] : [];
        }));

        const paid = new Map(ready.map(({item, quote}) => [item.hash, quote.paid]));

        doneCopies = 0;
        doneValue = 0;
        unconfirmed = 0;

        return perform("run", async signal => {
            const oldPrices = prices; // can change while something loads
            await checkItems(jobs);
            signal.throwIfAborted();
            if (action === "sell") {
                await checkPrices(jobs, oldPrices);
            }

            let lastActive = Date.now();
            const checkPause = () => {
                if (action === "sell" && Date.now() - lastActive > MaxPause) {
                    throw new OutdatedError("This was paused for more than 5 minutes, so prices may have changed. Check the list, then try again.");
                }
                lastActive = Date.now();
            };

            for (const [i, job] of jobs.entries()) {
                signal.throwIfAborted();
                checkPause();
                currentName = job.item.name;
                progress = action === "gems"
                    ? `Turning ${i + 1} of ${jobs.length} into gems, ${job.item.name}`
                    : `Putting ${i + 1} of ${jobs.length} up for sale, ${job.item.name}`;

                try {
                    if (action === "gems") {
                        await ItemActions.turnIntoGems(user, job.item, job.assetId, job.value, signal);
                    } else if (await ItemActions.sell(user, job.assetId, job.value, signal, checkPause)) {
                        unconfirmed++;
                    } else {
                        // The sale went through, whatever happens here
                        await MarketBids.fillBid(753, job.item.hash, CurrencyManager.storeCurrency, paid.get(job.item.hash)!).catch(e => console.error(e));
                    }
                } catch (e) {
                    // How Steam answers a wrong number of gems isn't known, an error status without a reason can be that too.
                    // Without this check the copy would count as gone while the user still has it.
                    const source = action === "gems" && (e instanceof RefusedError || e instanceof HTTPError)
                        ? guessed.get(job.item.hash)
                        : undefined;
                    const own = source ? await loadOwnGems(job, signal) : null;
                    if (own !== null) {
                        throw new OutdatedError(`${job.item.name} gives ${format(own)}, which isn't what ${source === "list"
                            ? "the \"Buy items to turn into gems\" list had saved for it"
                            : "the other cards of its game give"}. That copy wasn't turned into gems. Check the numbers, then try again.`);
                    }
                    if (e instanceof RefusedError) {
                        refused = new Set([...refused, job.assetId]);
                        oncopies(job.item.hash, (selection.get(job.item.hash) ?? 1) - 1);
                        await readSaved(); // without the one that was refused
                    } else if (!(e instanceof RateLimitError) && !(e instanceof OutdatedError) && !(e instanceof SignedOutError) && !(e instanceof DOMException && e.name === "AbortError")) {
                        // Counts as gone, trying again could cost one copy too many
                        await remove(job);
                    }
                    throw e;
                }

                guessed.delete(job.item.hash);
                doneCopies++;
                doneValue += job.value;
                await remove(job);
            }
        });
    }

    async function remove(job: Job): Promise<void> {
        ongone(job);
        // Only a saved copy of the list, Steam did its part already
        await InventoryApiFacade.removeAsset(user.steamId, job.assetId, job.item.hash).catch(e => console.error(e));
    }

    // Leaving the page would stop it halfway
    $effect(() => {
        if (task !== "run") {
            return;
        }
        const handler = (e: BeforeUnloadEvent) => e.preventDefault();
        window.addEventListener("beforeunload", handler);
        return () => window.removeEventListener("beforeunload", handler);
    });

    onMount(() => {
        heading.focus();
        settle();

        const update = () => {
            if (!task) {
                readSaved().catch(e => console.error(e)); // they can be loaded again
            }
        };
        update();
        const timer = setInterval(update, 60 * 1000);
        return () => clearInterval(timer);
    });

    onDestroy(() => {
        clearTimeout(settleTimer);
        abort?.abort();
    });
</script>


<div class="bar">
    <!-- The phone app presses this for its Back button -->
    <button type="button" class="btn_grey_grey btn_medium" class:btn_disabled={task !== null} disabled={task !== null} onclick={onback} data-back>
        <span>Back to items</span>
    </button>
    <h2 tabindex="-1" bind:this={heading}>{action === "gems" ? "Turn into gems" : "Put up for sale"}</h2>
</div>

{#if action === "sell"}
    <fieldset disabled={task !== null}>
        <legend>Price</legend>
        <label>
            <input type="radio" value="listing" bind:group={priceBy}>
            {#if difference === 0}
                Lowest price on the market
            {:else if !isDifferenceVisible}
                {difference < 0 ? "Just below" : "About"} the lowest price on the market
            {:else}
                {differencePrice} {difference < 0 ? "below" : "above"} the lowest price on the market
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
    <p>Some items were loaded by an older version. Press Refresh to see which ones can be turned into gems.</p>
{:else if unusable > 0}
    <p>{unusable} selected {unusable === 1 ? "item" : "items"} can't be {action === "gems" ? "turned into gems" : "sold"} and {unusable === 1 ? "is" : "are"} left out.</p>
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
                    <td>
                        {item.name} <span>{item.game}</span>
                        {#if quote && getGemSource(item)}
                            <span class="source">{getGemSource(item) === "card" ? "Gems from another card of this game" : "Gems from the Boosters page list"}</span>
                        {/if}
                        {#each quote ? getBidNotes(item, copies) : [] as note (note)}
                            <span class="source">{note}</span>
                        {/each}
                    </td>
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
                                    {getLastText(item)}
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
                You receive <strong>{format(readyValue)}</strong> for {readyCopies} {readyCopies === 1 ? "item" : "items"}.
                {#if action === "sell"}
                    Buyers pay {format(readyPaid)}.
                {/if}
                <br>{readyCopies.toLocaleString("en-US")} {readyCopies === 1 ? "request" : "requests"}, about {formatDuration(readyCopies)}.
                An old item list loads again first, 1 request for every 2,000 items.
            </div>
        {/if}
        <div class="bar">
            <!-- Stop and the button that sells never share a place -->
            {#if task || toLoad.length > 0}
                <button type="button" class="btn_medium {task ? "btn_grey_grey" : "btn_darkblue_white_innerfade"}"
                        class:btn_disabled={isStopping || isLoading} aria-disabled={isStopping || isLoading}
                        onclick={() => task ? stop() : load()}>
                    <span>
                        {#if task}
                            Stop
                        {:else}
                            Load {action === "gems" ? "gem values" : priceBy === "bid" ? "bids" : "prices"} ({action === "sell" && priceBy === "listing" ? "about " : ""}{requests} {requests === 1 ? "request" : "requests"})
                        {/if}
                    </span>
                </button>
            {/if}
            <span role="status">{progress ?? (isLoading ? "Waiting for your inventory to load" : "")}</span>
            {#if ready.length > 0 && !task}
                <button type="button" class="run btn_green_white_innerfade btn_medium"
                        class:btn_disabled={isSettling || isLoading} aria-disabled={isSettling || isLoading}
                        onclick={run}>
                    <span>{action === "gems" ? "Turn" : "Put"} {readyCopies} {readyCopies === 1 ? "item" : "items"} {action === "gems" ? "into gems" : "up for sale"}</span>
                </button>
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

    .run {
        margin-left: auto;
    }

    h2 {
        outline: none;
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
        border: 1px solid #a4d007;
        border-radius: 3px;
        background: #1b1d22;
        color: #dfe3e6;
    }

    .error {
        border-color: #ff7b7b;
        color: #ffb3b3;
    }

    table {
        width: 100%;
        min-width: 640px; /* leaves room for the names, the window scrolls sideways */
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

    .source {
        display: block;
        font-size: 12px;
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
