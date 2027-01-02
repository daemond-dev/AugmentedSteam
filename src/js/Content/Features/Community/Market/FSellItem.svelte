<script lang="ts">
    import InventoryApiFacade from "@Content/Facades/InventoryApiFacade";
    import {isTradeLocked} from "@Background/Modules/Inventory/tradeLock";
    import {BidsChanged} from "@Content/Features/Community/Market/FBuyOrders";
    import type {OwnCopies} from "@Content/Features/Community/Market/FSellItem";
    import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
    import Price from "@Content/Modules/Currency/Price";
    import {formatAge, isOld} from "@Content/Modules/Market/age";
    import {getStep, getTopCopies} from "@Content/Modules/Market/bidPrice";
    import {getListedPrice} from "@Content/Modules/Market/getReceivedAmount";
    import ItemActions from "@Content/Modules/Market/ItemActions";
    import {getLoadError, getReloadMessage} from "@Content/Modules/Market/loadError";
    import MarketBids, {type TMarketBid} from "@Content/Modules/Market/MarketBids";
    import OwnAccounts, {canBeBid} from "@Content/Modules/Market/OwnAccounts";
    import {formatPackPrice} from "@Content/Modules/Market/packPrice";
    import {getReceived} from "@Content/Modules/Market/profit";
    import {LockAge} from "@Content/Modules/Market/Purchases";
    import RefusedError from "@Content/Modules/Market/RefusedError";
    import SignedOutError from "@Content/Modules/Market/SignedOutError";
    import SoldCounts from "@Content/Modules/Market/SoldCounts";
    import {RateLimitError} from "@Content/Modules/Market/SteamQueue";
    import WalletFees from "@Content/Modules/Market/WalletFees";
    import type UserInterface from "@Content/Modules/User/UserInterface";
    import {onDestroy, onMount, untrack} from "svelte";

    const PriceAge = 5 * 60 * 1000;

    type PriceSource = "lowestListing"|"belowLowest"|"usual"|"amount";

    interface Props {
        user: UserInterface,
        hash: string,
        buttonClass: string, // of Steam's own button
        initial: OwnCopies,
        onload: (refresh: boolean) => Promise<void>
    }

    let { user, hash, buttonClass, initial, onload }: Props = $props();

    let own: OwnCopies = $state.raw(untrack(() => initial));
    let isOpen = $state(false);
    let isSelling = $state(false);
    let isLoading = $state(false);
    let isReading = $state(false); // the bid and the lowest listing
    let readAt = 0;
    let filledFrom: PriceSource|null = $state(null); // null when the user typed the price
    let bid: TMarketBid|null = $state.raw(null);
    let isOwnBid = $state(false); // it can be the user's own buy order
    let usual: number|null = $state.raw(null); // what people pay
    let text = $state("");
    let count = $state(1);
    let done: {copies: number, unconfirmed: number}|null = $state(null);
    let error: string|null = $state(null);
    const abort = new AbortController();

    const assets = $derived(own.item?.assets.filter(({isMarketable}) => isMarketable) ?? []);
    const unusable = $derived(own.item?.assets.filter(({isMarketable}) => !isMarketable) ?? []);
    /** Together by day, the earliest first */
    const locks = $derived.by(() => {
        const now = Date.now();
        const groups: Map<string, {copies: number, until: number|null, isBought: boolean}> = new Map();
        const add = (copies: number, until: number|null, isBought: boolean) => {
            const key = `${until === null ? "" : new Date(until).toDateString()}${isBought}`;
            groups.set(key, {copies: (groups.get(key)?.copies ?? 0) + copies, until, isBought});
        };
        unusable.filter(asset => isTradeLocked(asset, now)).forEach(({amount, tradableAt}) => add(amount, tradableAt ?? null, false));
        own.bought.filter(({at}) => at + LockAge > now).forEach(({copies, at}) => add(copies, at + LockAge, true));
        return Array.from(groups.values()).sort((a, b) => (a.until ?? Infinity) - (b.until ?? Infinity));
    });
    const unsellable = $derived(unusable.filter(asset => !isTradeLocked(asset, Date.now())).length); // for another reason
    const isOutdated = $derived(isOld(own.loadedAt, Date.now()));
    const isPack = $derived(hash.endsWith(" Booster Pack"));
    const currency = CurrencyManager.storeCurrency;
    const format = (amount: number) => isPack ? formatPackPrice(amount / 100, currency) : new Price(amount / 100, currency).toString();
    const paid = $derived(parse(text));
    const received = $derived(paid === null ? 0 : getReceived(paid));
    const listed = $derived(paid === null ? 0 : getListedPrice(paid));
    /** What can keep a sale to the highest bid from going the way it looks */
    const bidNotes = $derived.by(() => {
        const notes: string[] = [];
        if (!bid || bid.amount <= 0 || paid === null || listed !== getListedPrice(bid.amount)) {
            return notes;
        }
        const wanted = getTopCopies(bid);
        if (wanted !== null && wanted < count) {
            notes.push(`Only ${wanted.toLocaleString("en-US")} wanted at this price.`);
        }
        if (isOwnBid) {
            notes.push("The bid may be your own buy order.");
        }
        return notes;
    });

    /** In hundredths. The lowest listing first, that one is filled in. */
    const options = $derived.by(() => {
        const result: Array<{from: PriceSource, label: string, amount: number}> = [];
        if (!bid) {
            return result;
        }
        const {lowestListing, amount} = bid;
        const step = getStep(currency);
        // At the highest bid or under it, Steam sells to that bid
        const isPrice = (price: number) => price > amount && price >= WalletFees.lowestPrice;
        if (lowestListing > 0) {
            result.push({from: "lowestListing", label: "Lowest listing", amount: lowestListing});
            const below = getListedPrice(lowestListing - step);
            if (below < lowestListing && isPrice(below)) {
                result.push({from: "belowLowest", label: `${new Price((lowestListing - below) / 100, currency).toString()} below lowest`, amount: below});
            }
        }
        const usualPrice = usual === null ? 0 : getListedPrice(usual);
        if (isPrice(usualPrice) && !result.some(option => option.amount === usualPrice)) {
            result.push({from: "usual", label: "Usual price", amount: usualPrice});
        }
        if (amount > 0) {
            const wanted = getTopCopies(bid);
            result.push({from: "amount", label: `Highest bid${wanted === null ? "" : `, ${wanted.toLocaleString("en-US")} wanted`}`, amount});
        }
        return result;
    });

    export function update(copies: OwnCopies|null): void {
        if (copies) {
            own = copies;
        }
    }

    /** In hundredths. Null when it isn't clearly a price, like one with two separators. */
    function parse(value: string): number|null {
        const match = value.match(/^[^\d.,]*(\d+)(?:[.,](\d{1,2}))?[^\d.,]*$/);
        const amount = match ? Number(match[1] + (match[2] ?? "").padEnd(2, "0")) : 0;
        return amount >= WalletFees.lowestPrice ? amount : null;
    }

    /** Only the number. Some currencies have a dot in their symbol, and larger prices would have a separator. */
    function fill({from, amount}: {from: PriceSource, amount: number}): void {
        text = (amount / 100).toFixed(2).replace(".", CurrencyManager.getCurrencyInfo(currency).format.decimal);
        filledFrom = from;
    }

    /** After the prices changed. A typed one stays. */
    function refill(): void {
        if (!filledFrom) {
            return;
        }
        const option = options.find(({from}) => from === filledFrom) ?? options.find(({amount}) => amount === paid);
        if (option) {
            fill(option);
        } else {
            text = "";
        }
    }

    async function setBid(current: TMarketBid): Promise<void> {
        // Nobody can sell to themselves. The user's other accounts can buy it.
        const orders = (await OwnAccounts.getOrders(user.steamId).catch(() => null))?.get(hash) ?? [];
        isOwnBid = orders.some(order => order.steamId === user.steamId && canBeBid(order, current));
        bid = current;
    }

    /** What Steam's page loaded for its own list. Sends nothing. */
    async function updateBid(): Promise<void> {
        if (!isOpen || isSelling || isReading) {
            return;
        }
        const current = await MarketBids.getLatest(753, hash, currency);
        if (current && isOpen && !isSelling && !isReading) {
            if (!bid) {
                error = null; // the prices that couldn't be loaded are here now
            }
            await setBid(current);
            refill();
        }
    }

    /** A price to sell at has to be a current one. Steam's page mostly has it, so this rarely sends anything. */
    async function readBid(): Promise<void> {
        isReading = true;
        try {
            const current = await MarketBids.getForOrder(753, hash, {currency, signal: abort.signal});
            if (current.currency === currency) {
                await setBid(current);
            } else {
                bid = null;
            }
            usual = (await SoldCounts.getFromPage(753, hash).catch(() => null))?.expected ?? null; // sends nothing
        } catch (e) {
            console.error(e);
            bid = null;
            error = getLoadError(e, "Couldn't load the current prices. Enter a price, or try again in a minute.");
        }
        readAt = Date.now();
        isReading = false;
    }

    /** The form can stay open while the phone is locked */
    async function onvisibilitychange(): Promise<void> {
        if (document.visibilityState !== "visible" || !isOpen || isSelling || isReading || Date.now() - readAt < PriceAge) {
            return;
        }
        error = null;
        await readBid();
        refill();
    }

    async function open(): Promise<void> {
        if (isReading) {
            return;
        }
        done = null;
        error = null;
        count = 1;
        await readBid();
        text = "";
        filledFrom = null;
        const option = options.find(({from}) => from === "lowestListing") ?? options.find(({from}) => from === "amount");
        if (option) {
            fill(option);
        }
        isOpen = true;
    }

    async function sell(e: SubmitEvent): Promise<void> {
        e.preventDefault();
        if (isSelling || isReading || paid === null || received <= 0) {
            return;
        }
        // What's on screen now is what gets sent
        const price = received;
        const buyerPays = listed;
        const ids = assets.slice(0, count).map(({id}) => id);
        isSelling = true;
        error = null;
        const result = {copies: 0, unconfirmed: 0};
        for (const id of ids) {
            try {
                if (await ItemActions.sell(user, id, price, abort.signal)) {
                    result.unconfirmed++;
                } else {
                    await MarketBids.fillBid(753, hash, currency, buyerPays).catch(e => console.error(e));
                }
                result.copies++;
            } catch (e) {
                if (abort.signal.aborted) {
                    break;
                }
                console.error(e);
                if (e instanceof RateLimitError || e instanceof SignedOutError) { // nothing was sent
                    error = e.message;
                    break;
                }
                if (e instanceof RefusedError) {
                    error = `Steam refused the sale. Its reason was "${e.message}"`;
                    break;
                }
                // It can be up for sale, so this copy isn't offered again until the items are loaded
                error = getReloadMessage() ?? "Steam's reply didn't arrive, so it may be up for sale already. Check your listings before you try again.";
            }
            await InventoryApiFacade.removeAsset(user.steamId, id, hash).catch(e => console.error(e));
            if (error) {
                break;
            }
        }
        done = result.copies > 0 ? result : null;
        await onload(false).catch(e => console.error(e));
        isOpen = error !== null && assets.length > 0;
        count = Math.min(count, Math.max(1, assets.length));
        isSelling = false;
        await updateBid().catch(e => console.error(e)); // it waited for the sale
    }

    async function refresh(): Promise<void> {
        if (isLoading) {
            return;
        }
        isLoading = true;
        error = null;
        try {
            await onload(true);
        } catch (e) {
            console.error(e);
            error = e instanceof RateLimitError ? e.message : getReloadMessage() ?? "Couldn't load your items. Wait a minute, then try again.";
        }
        isLoading = false;
    }

    function getUntil({until, isBought}: {until: number|null, isBought: boolean}): string {
        if (until === null) {
            return "";
        }
        const isThisYear = new Date(until).getFullYear() === new Date().getFullYear();
        const date = new Date(until).toLocaleDateString("en-US", {month: "short", day: "numeric", ...(isThisYear ? {} : {year: "numeric"})});
        return ` until ${isBought ? "about " : ""}${date}`;
    }

    onMount(() => {
        const onchange = () => {
            updateBid().catch(e => console.error(e));
        };
        window.addEventListener(BidsChanged, onchange);
        return () => window.removeEventListener(BidsChanged, onchange);
    });
    onDestroy(() => abort.abort());
</script>


<svelte:window onbeforeunload={e => isSelling && e.preventDefault()} />
<svelte:document {onvisibilitychange} />

<div class="sell">
    {#if isOpen}
        <form onsubmit={sell}>
            <label>
                <span>Buyer pays</span>
                <input type="text" inputmode="decimal" bind:value={text} disabled={isSelling} oninput={() => filledFrom = null}>
            </label>
            {#if options.length > 0}
                <div class="prices" role="radiogroup" aria-label="Price">
                    {#each options as option (option.from)}
                        <label class:picked={filledFrom === option.from}>
                            <input type="radio" name="as-sell-price" checked={filledFrom === option.from} disabled={isSelling} onclick={() => fill(option)}>
                            <span>{option.label}</span>
                            <span class="price">{format(option.amount)}</span>
                        </label>
                    {/each}
                </div>
            {/if}
            {#if assets.length > 1}
                <label>
                    <span>Copies</span>
                    <input type="number" inputmode="numeric" min="1" max={assets.length} value={count} disabled={isSelling}
                           onchange={e => {
                               count = Math.min(assets.length, Math.max(1, Math.floor(e.currentTarget.valueAsNumber) || 1));
                               e.currentTarget.value = String(count);
                           }}>
                    <span>of {assets.length.toLocaleString("en-US")}</span>
                </label>
            {/if}
            <p>
                {#if paid === null}
                    Enter a price of {new Price(WalletFees.lowestPrice / 100, currency).toString()} or more.
                {:else}
                    {listed === paid ? "You" : `Buyer pays ${format(listed)}, you`} receive {format(received)}{count > 1 ? ` for each, ${new Price(received * count / 100, currency).toString()} in total` : ""}
                {/if}
                {#each bidNotes as note (note)}<br>{note}{/each}
            </p>
            <div class="actions">
                <button type="button" class="fill" disabled={isSelling} onclick={() => isOpen = false}>Cancel</button>
                <button type="submit" class={buttonClass} disabled={isSelling || isReading || paid === null}>{isSelling ? "Putting up for sale" : "Put up for sale"}</button>
            </div>
        </form>
    {:else if assets.length > 0}
        <button type="button" class={buttonClass} disabled={isReading} onclick={open}>Sell</button>
    {/if}

    {#if done}
        <p role="status">
            Put {done.copies.toLocaleString("en-US")} {done.copies === 1 ? "copy" : "copies"} up for sale.
            {#if done.unconfirmed > 0}
                Confirm {done.copies === 1 ? "it" : done.unconfirmed === done.copies ? "them" : `${done.unconfirmed} of them`} in the Steam mobile app or by email.
            {/if}
        </p>
    {:else if assets.length === 0 && unsellable > 0}
        <p>{unsellable === 1 ? "Your copy" : `Your ${unsellable.toLocaleString("en-US")} copies`} can't be sold right now.</p>
    {/if}
    {#if locks.length > 0}
        <p>{#each locks as lock, i (i)}{#if i > 0}<br>{/if}{lock.copies.toLocaleString("en-US")} locked{getUntil(lock)}{/each}</p>
    {/if}
    {#if !done && assets.length === 0 && isOutdated}
        <p>{locks.length > 0 || unsellable > 0 ? "Items" : "None in your items,"} loaded {formatAge(own.loadedAt, Date.now())}.</p>
    {/if}
    {#if !done && assets.length === 0 && isOutdated}
        <button type="button" class="fill" disabled={isLoading} onclick={refresh}>{isLoading ? "Loading your items" : "Load items"}</button>
    {/if}
    {#if error}<p class="error" role="alert">{error}</p>{/if}
</div>


<style>
    .sell, form {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 10px;
        width: 100%;
    }

    label {
        display: flex;
        align-items: center;
        gap: 10px;
    }

    input:not([type="radio"]) {
        width: 110px;
        min-height: 44px;
        padding: 0 10px;
        border: 1px solid var(--color-dull-8, #4b5563);
        border-radius: 3px;
        background: #1b1d22;
        color: #fff;
        font: inherit;
        font-size: 16px;
    }

    .prices {
        width: 100%;
        max-width: 360px;
        border: 1px solid var(--color-dull-8, #3d4450);
        border-radius: 3px;
    }

    .prices label {
        min-height: 44px;
        padding: 0 12px;
        font-size: 14px;
        cursor: pointer;
    }

    .prices label + label {
        border-top: 1px solid var(--color-dull-8, #3d4450);
    }

    .prices .picked {
        background: rgb(103 193 245 / 15%);
        color: #fff;
    }

    .prices input {
        flex: none;
        margin: 0;
    }

    .price {
        margin-left: auto;
        white-space: nowrap;
    }

    .actions {
        display: flex;
        gap: 10px;
        width: 100%;
        max-width: 360px;
    }

    .actions button {
        white-space: nowrap;
        flex: 1 1 auto;
        min-width: 0;
        padding: 0 12px;
    }

    button {
        min-width: 150px;
        min-height: 44px;
        border: 0;
        font-family: inherit;
        cursor: pointer;
    }

    button:disabled {
        opacity: 0.5;
        cursor: default;
    }

    .fill {
        padding: 0 14px;
        border-radius: 3px;
        background: var(--color-dull-8, #3d4450);
        color: #fff;
        font-size: 14px;
    }

    p {
        margin: 0;
        text-align: center;
    }

    .error {
        color: #ef806c;
    }
</style>
