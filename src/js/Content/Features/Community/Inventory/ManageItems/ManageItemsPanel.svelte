<script lang="ts">
    import {type InventorySummary, ItemType} from "@Background/Modules/Inventory/_types";
    import InventoryApiFacade from "@Content/Facades/InventoryApiFacade";
    import BadgeLevels, {type BadgeLevelMap} from "@Content/Modules/Community/BadgeLevels";
    import ItemPrices, {type ItemPriceMap} from "@Content/Modules/Market/ItemPrices";
    import CardSets from "@Content/Modules/Market/CardSets";
    import type UserInterface from "@Content/Modules/User/UserInterface";
    import DuplicateRows from "@Content/Features/Community/Inventory/ManageItems/DuplicateRows.svelte";
    import GroupHeader from "@Content/Features/Community/Inventory/ManageItems/GroupHeader.svelte";
    import ValueTab from "@Content/Features/Community/Inventory/ManageItems/ValueTab.svelte";
    import ItemTile from "@Content/Features/Community/Inventory/ManageItems/ItemTile.svelte";
    import {
        countForTotal, filterItems, findDuplicates, getOwnedCards, groupItems, limitGroups, type ItemFilter, type SortBy
    } from "@Content/Features/Community/Inventory/ManageItems/itemList";
    import Modal from "@Core/Modals/Contained/Modal.svelte";
    import ErrorParser from "@Core/Errors/ErrorParser";
    import {onMount} from "svelte";

    const PageSize = 200;

    interface Props {
        user: UserInterface,
        onclose: () => void
    }

    let { user, onclose }: Props = $props();

    let summary = $state.raw<InventorySummary|null>(null);
    let levels: BadgeLevelMap = $state.raw({});
    let setSizes: Map<number, number> = $state.raw(new Map());
    let panel = $state() as HTMLElement;
    let isLoading: boolean = $state(false);
    let error: string|null = $state(null);

    let prices: ItemPriceMap = $state.raw({});

    let tab: "items"|"duplicates"|"value" = $state("items");
    let sortBy: SortBy = $state("game");
    let filter: ItemFilter = $state({
        search: "",
        type: "",
        foilOnly: false,
        tradableOnly: false,
        marketableOnly: false
    });
    let limit: number = $state(PageSize);

    const items = $derived(summary?.items ?? []);
    const types = $derived(
        Array.from(new Map(items.map(({type, typeName}) => [type, typeName] as const)))
            .sort((a, b) => a[1].localeCompare(b[1]))
    );

    const listed = $derived(filterItems(items, filter));
    const groups = $derived(groupItems(listed, sortBy));

    const duplicates = $derived(findDuplicates(items, summary?.loadedAt ?? 0, levels));
    const duplicateGroups = $derived(groupItems(duplicates, "game"));
    const gamesWithoutLevel = $derived(
        new Set(duplicates.filter(d => d.extraAfterBadge === "unknown").map(d => d.item.appid)).size
    );

    const total = $derived(tab === "items" ? listed.length : duplicates.length);
    const totalCopies = $derived(listed.reduce((sum, entry) => sum + countForTotal(entry), 0));

    $effect(() => {
        // Start from the top whenever something else is listed
        void [tab, sortBy, filter.search, filter.type, filter.foilOnly, filter.tradableOnly, filter.marketableOnly];
        limit = PageSize;
    });

    function getErrorMessage(e: unknown): string {
        const {name, message} = ErrorParser.parse(e instanceof Error ? e.message : "");
        if (name?.endsWith("RateLimitError") && message) {
            return message;
        }
        if (name?.endsWith("LoginError")) {
            return "Steam says you're signed out. Sign in, then reload this page.";
        }
        return "Couldn't load your items. Wait a minute, then try again.";
    }

    async function loadSaved(): Promise<void> {
        [levels, setSizes, prices] = await Promise.all([
            BadgeLevels.getSaved(user.steamId),
            CardSets.getSavedSizes(),
            ItemPrices.getSaved()
        ]);
    }

    async function dropExpiredPrices(): Promise<void> {
        const saved = await ItemPrices.getSaved();
        if (Object.keys(prices).some(hash => !(hash in saved))) {
            prices = saved;
        }
    }

    async function load(refresh: boolean): Promise<void> {
        isLoading = true;
        error = null;
        try {
            summary = await InventoryApiFacade.getItems(refresh);
            await loadSaved();
        } catch (e) {
            console.error(e);
            error = getErrorMessage(e);
        }
        isLoading = false;
    }

    function formatTime(time: number): string {
        const date = new Date(time);
        return date.toDateString() === new Date().toDateString()
            ? date.toLocaleTimeString([], {hour: "numeric", minute: "2-digit"})
            : date.toLocaleString([], {month: "short", day: "numeric", hour: "numeric", minute: "2-digit"});
    }

    /** Steam's page stays below the panel, keep the keyboard and its shortcuts out of it */
    function takeKeyboard(): () => void {
        const covered = [...document.body.children]
            .filter((node): node is HTMLElement => node instanceof HTMLElement && !node.inert && !node.contains(panel));
        for (const node of covered) {
            node.inert = true;
        }
        panel.focus();

        // Escape clears the search field or closes a list first, it shouldn't close the panel as well
        let isEscapeUsed = false;
        panel.addEventListener("keydown", e => {
            const {target} = e;
            isEscapeUsed = e.key === "Escape"
                && ((target instanceof HTMLInputElement && target.type === "search" && target.value !== "")
                    || target instanceof HTMLSelectElement);
            e.stopPropagation();
        });
        panel.addEventListener("keyup", e => {
            if (e.key !== "Escape" || isEscapeUsed) {
                e.stopPropagation();
            }
            isEscapeUsed = false;
        });

        return () => {
            for (const node of covered) {
                node.inert = false;
            }
        };
    }

    onMount(() => {
        const returnKeyboard = takeKeyboard();
        load(false);

        // Badge and market pages are opened in other tabs
        const handler = () => {
            if (document.visibilityState === "visible") {
                loadSaved().catch(e => console.error(e));
            }
        };
        document.addEventListener("visibilitychange", handler);
        const timer = setInterval(() => dropExpiredPrices().catch(e => console.error(e)), 60 * 1000);
        return () => {
            clearInterval(timer);
            document.removeEventListener("visibilitychange", handler);
            returnKeyboard();
        };
    });
</script>


<Modal title="Manage items" showClose oncancel={onclose}>
    <div class="panel" tabindex="-1" bind:this={panel}>
        <div class="bar">
            <div class="tabs" role="tablist">
                <button type="button" role="tab" aria-selected={tab === "items"} onclick={() => tab = "items"}>Items</button>
                <button type="button" role="tab" aria-selected={tab === "duplicates"} onclick={() => tab = "duplicates"}>Duplicates</button>
                <button type="button" role="tab" aria-selected={tab === "value"} onclick={() => tab = "value"}>Value</button>
            </div>
            <div class="status">
                {#if isLoading}
                    <span role="status">Loading your items. This takes about 5 seconds for every 2,000.</span>
                {:else}
                    {#if summary}<span>Loaded {formatTime(summary.loadedAt)}</span>{/if}
                    <button type="button" class="btn_grey_grey btn_small" onclick={() => load(summary !== null)}
                            title="Sends Steam one request for every 2,000 items.">
                        <span>{summary ? "Refresh" : "Load items"}</span>
                    </button>
                {/if}
            </div>
        </div>

        {#if error}
            <div class="error" role="alert">{error}</div>
        {/if}

        {#if summary}
            {#if tab === "items"}
                <div class="filters">
                    <input type="search" placeholder="Search by item or game" aria-label="Search by item or game" bind:value={filter.search}>
                    <label>Sort by
                        <select bind:value={sortBy}>
                            <option value="game">Game</option>
                            <option value="type">Type</option>
                            <option value="copies">Copies</option>
                        </select>
                    </label>
                    <label>Type
                        <select bind:value={filter.type}>
                            <option value="">All types</option>
                            {#each types as [type, name] (type)}
                                <option value={type}>{name}</option>
                            {/each}
                        </select>
                    </label>
                    <label><input type="checkbox" bind:checked={filter.foilOnly}> Foil only</label>
                    <label><input type="checkbox" bind:checked={filter.tradableOnly}> Tradable only</label>
                    <label><input type="checkbox" bind:checked={filter.marketableOnly}> Marketable only</label>
                </div>

                <div class="summary">
                    {listed.length.toLocaleString("en-US")} different items, {totalCopies.toLocaleString("en-US")} counting copies
                </div>

                {#each limitGroups(groups, limit) as group (group.key)}
                    <section>
                        {#if group.title}
                            <GroupHeader {user} title={group.title} appid={group.appid} {levels} {setSizes}
                                         owned={group.appid === null ? [] : getOwnedCards(items, group.appid)}
                                         onload={loadSaved} />
                        {/if}
                        <div class="tiles">
                            {#each group.items as {item, copies} (item.hash)}
                                <ItemTile {item} {copies} price={prices[item.hash]} showGame={sortBy !== "game"} />
                            {/each}
                        </div>
                    </section>
                {:else}
                    <p>{items.length === 0 ? "You don't have any Steam items." : "No items match. Clear a filter to see more."}</p>
                {/each}
            {:else if tab === "duplicates"}
                <div class="summary">
                    Extra after badge counts the copies left once the badge is at level 5, or level 1 for foils.
                </div>
                {#if gamesWithoutLevel > 0}
                    <div class="summary">
                        Badge level unknown for {gamesWithoutLevel} {gamesWithoutLevel === 1 ? "game" : "games"}.
                        Levels are saved from each page of <a href="{user.profileUrl.replace(/\/$/, "")}/badges/" target="_blank">your badges</a> that you open.
                    </div>
                {/if}

                {#each limitGroups(duplicateGroups, limit) as group (group.key)}
                    <section>
                        <GroupHeader {user} title={group.title} appid={group.appid} {levels} {setSizes}
                                     owned={getOwnedCards(items, group.appid!)} onload={loadSaved} />
                        <DuplicateRows items={group.items} />
                    </section>
                {:else}
                    <p>You don't have any duplicates.</p>
                {/each}
            {/if}

            <!-- Stays in the page, prices keep loading while another tab is open -->
            <div hidden={tab !== "value"}>
                <ValueTab {items} {setSizes} {prices} onprices={loaded => prices = loaded} />
            </div>

            {#if tab !== "value" && total > limit}
                <button type="button" class="btn_grey_grey btn_medium more" onclick={() => limit += PageSize}>
                    <span>Show {Math.min(PageSize, total - limit)} more</span>
                </button>
            {/if}
        {/if}
    </div>
</Modal>


<style>
    .panel {
        width: min(1100px, calc(100vw - 160px));
        min-height: calc(100vh - 230px); /* the same for both tabs */
        font-size: 14px;
        outline: none;
    }

    .bar, .filters, .status {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px 16px;
    }

    .bar {
        justify-content: space-between;
        margin-bottom: 16px;
    }

    .tabs {
        display: flex;
        gap: 4px;
    }

    .tabs button {
        padding: 8px 16px;
        border: 0;
        border-bottom: 2px solid transparent;
        background: none;
        color: inherit;
        font: inherit;
        cursor: pointer;

        &:hover {
            color: #ffffff;
        }

        &[aria-selected="true"] {
            border-color: #1a9fff;
            color: #ffffff;
        }
    }

    .filters label {
        display: flex;
        align-items: center;
        gap: 6px;
    }

    .filters input[type="search"], select {
        padding: 6px 8px;
        border: 1px solid #000000;
        border-radius: 3px;
        background: #1b1d22;
        color: #dfe3e6;
        font: inherit;
    }

    .filters input[type="search"] {
        width: 220px;
    }

    .summary {
        margin: 12px 0;
    }

    .summary a {
        color: #66c0f4;
        text-decoration: underline;
    }

    .error {
        margin-bottom: 12px;
        padding: 10px;
        border-left: 3px solid #ff7b7b;
        background: #1b1d22;
        color: #ffb3b3;
    }

    section {
        margin-bottom: 20px;
    }

    .tiles {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(110px, 1fr));
        gap: 8px;
    }

    .more {
        display: block;
        margin: 0 auto;
    }
</style>
