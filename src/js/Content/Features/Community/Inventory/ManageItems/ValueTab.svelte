<script lang="ts">
    import type {InventoryItem} from "@Background/Modules/Inventory/_types";
    import Price from "@Content/Modules/Currency/Price";
    import {formatAge, isOld} from "@Content/Modules/Market/age";
    import ItemPrices, {type ItemPriceMap, type KeptPrice} from "@Content/Modules/Market/ItemPrices";
    import {getLoadError} from "@Content/Modules/Market/loadError";
    import getGameValues, {type GameValue} from "@Content/Features/Community/Inventory/ManageItems/gameValues";
    import getOldest from "@Content/Features/Community/Inventory/ManageItems/oldest";
    import {onDestroy, tick} from "svelte";
    import {SvelteSet} from "svelte/reactivity";

    const PageSize = 200;

    interface Props {
        items: InventoryItem[],
        setSizes: Map<number, number>,
        prices: ItemPriceMap,
        kept: Record<string, KeptPrice>, // also older ones
        onprices: (prices: ItemPriceMap) => void
    }

    let { items, setSizes, prices, kept, onprices }: Props = $props();

    const ticked: SvelteSet<number> = new SvelteSet();
    let search: string = $state("");
    let limit: number = $state(PageSize);
    let progress: string|null = $state(null);
    let error: string|null = $state(null);
    let abort: AbortController|null = $state.raw(null);

    const games = $derived(getGameValues(items, prices, kept));
    const now = $derived((void games, Date.now()));
    const shown = $derived(games.filter(({game}) => game.toLowerCase().includes(search.trim().toLowerCase())));
    const priced = $derived(games.filter(game => game.unknown < game.items.length));
    const partial = $derived(priced.filter(game => game.unknown > 0).length);

    const toLoad = $derived(games.filter(({appid}) => ticked.has(appid)).flatMap(({unloaded}) => unloaded));
    const requests = $derived(ItemPrices.estimateRequests(toLoad, setSizes));

    const total = $derived(games.reduce((sum, {value}) => sum + value, 0));
    const loadedAt = $derived(getOldest(games.map(game => game.loadedAt)));
    const unlisted = $derived(games.reduce((sum, game) => sum + game.unlisted, 0));

    function toggle({appid}: GameValue): void {
        if (!ticked.delete(appid)) {
            ticked.add(appid);
        }
    }

    async function load(): Promise<void> {
        const controller = new AbortController();
        abort = controller;
        error = null;
        try {
            await ItemPrices.load(toLoad, setSizes, controller.signal, (request, of, loaded) => {
                progress = `Loading prices, request ${request} of ${Math.max(request, of)}`;
                onprices({...prices, ...loaded});
            });
        } catch (e) {
            if (!controller.signal.aborted) {
                console.error(e);
                error = getLoadError(e, "Couldn't load all prices. Wait a minute, then try again.");
            }
        }

        try {
            onprices(await ItemPrices.getSaved());
            await tick();
            // Otherwise they'd be loaded again with the next ones when their prices expire
            games.filter(({unloaded}) => unloaded.length === 0).forEach(({appid}) => ticked.delete(appid));
        } catch (e) {
            console.error(e);
        } finally {
            progress = null;
            abort = null;
        }
    }

    function onclick(): void {
        if (abort) {
            abort.abort();
            progress = "Stopping";
        } else if (toLoad.length > 0) {
            load();
        }
    }

    onDestroy(() => abort?.abort());
</script>


<div class="bar">
    <input type="search" placeholder="Search by game" aria-label="Search by game" bind:value={search}>
    <!-- One button for both, the keyboard focus would leave the panel if it was replaced -->
    <button type="button" class="btn_medium {abort ? "btn_grey_grey" : "btn_darkblue_white_innerfade"}"
            class:btn_disabled={!abort && toLoad.length === 0} aria-disabled={!abort && toLoad.length === 0} {onclick}>
        <span>
            {#if abort}
                Stop
            {:else}
                Load prices{requests > 0 ? ` (about ${requests} ${requests === 1 ? "request" : "requests"})` : ""}
            {/if}
        </span>
    </button>
    <span role="status">{progress ?? (toLoad.length === 0 ? "Tick the games you want prices for." : "")}</span>
</div>

{#if error}
    <div class="error" role="alert">{error}</div>
{/if}

{#if total > 0 || unlisted > 0}
    <p>
        <strong>{new Price(total).toString()}</strong>
        for {priced.length} {priced.length === 1 ? "game" : "games"}, at the lowest prices, before fees.
        {#if partial > 0}
            {partial} {partial === 1 ? "game has" : "games have"} items without a price.
        {/if}
        {#if unlisted > 0}
            {unlisted} {unlisted === 1 ? "item has" : "items have"} no listings.
        {/if}
        {#if loadedAt !== null && isOld(loadedAt, now)}
            Oldest price from {formatAge(loadedAt, now)}.
        {/if}
    </p>
{/if}

<table>
    <thead>
        <tr>
            <th>Game</th>
            <th class="number">Items you can sell</th>
            <th class="number">Value</th>
        </tr>
    </thead>
    <tbody>
        {#each shown.slice(0, limit) as game (game.appid)}
            {@const isLoaded = game.unloaded.length === 0}
            <tr>
                <td>
                    <label>
                        <input type="checkbox" checked={isLoaded || ticked.has(game.appid)} disabled={isLoaded || abort !== null}
                               onchange={() => toggle(game)}>
                        {game.game}
                    </label>
                </td>
                <td class="number">{game.copies.toLocaleString("en-US")}</td>
                <td class="number">
                    {#if game.unknown < game.items.length}
                        {new Price(game.value).toString()}{#if game.unknown > 0}<span>, {game.unknown} not loaded</span>{/if}
                        {#if game.loadedAt !== null && isOld(game.loadedAt, now)}<span class="age">{formatAge(game.loadedAt, now)}</span>{/if}
                    {/if}
                </td>
            </tr>
        {:else}
            <tr>
                <td colspan="3">{games.length === 0 ? "You don't have any items to sell." : "No games match. Clear the search to see more."}</td>
            </tr>
        {/each}
    </tbody>
</table>

{#if shown.length > limit}
    <button type="button" class="btn_grey_grey btn_medium more" onclick={() => limit += PageSize}>
        <span>Show {Math.min(PageSize, shown.length - limit)} more</span>
    </button>
{/if}


<style>
    .bar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px 16px;
    }

    input[type="search"] {
        width: 220px;
        padding: 6px 8px;
        border: 1px solid #000000;
        border-radius: 3px;
        background: #1b1d22;
        color: #dfe3e6;
        font: inherit;
    }

    .error {
        margin-top: 12px;
        padding: 10px;
        border: 1px solid #ff7b7b;
        border-radius: 3px;
        background: #1b1d22;
        color: #ffb3b3;
    }

    p {
        margin: 12px 0;
    }

    strong {
        color: #ffffff;
        font-size: 18px;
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

    .age {
        display: block;
        font-size: 0.9em;
    }

    label {
        display: flex;
        align-items: center;
        gap: 8px;
        cursor: pointer;
    }

    .number {
        width: 170px;
        text-align: right;
    }

    .more {
        display: block;
        margin: 0 auto;
    }
</style>
