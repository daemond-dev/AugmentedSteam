<script lang="ts">
    import LoadJobBar from "@Content/Modules/LoadJobs/LoadJobBar.svelte";
    import {type InventorySummary, ItemType} from "@Background/Modules/Inventory/_types";
    import InventoryApiFacade from "@Content/Facades/InventoryApiFacade";
    import PriceLoad from "@Content/Features/Community/Inventory/ManageItems/priceLoad.svelte";
    import PriceLoadBox from "@Content/Features/Community/Inventory/ManageItems/PriceLoadBox.svelte";
    import BadgeLevelsLoad from "@Content/Modules/Community/BadgeLevelsLoad.svelte";
    import {getItemRequests} from "@Content/Modules/Community/itemsLoad";
    import {addUnmade} from "@Content/Modules/Community/loadBadgeLevels";
    import BadgeLevels, {type BadgeLevelMap} from "@Content/Modules/Community/BadgeLevels";
    import ItemPrices, {type ItemPriceMap} from "@Content/Modules/Market/ItemPrices";
    import CardSets from "@Content/Modules/Market/CardSets";
    import GemValues, {resolveGemValues, type SavedGems} from "@Content/Modules/Market/GemValues";
    import ItemActions from "@Content/Modules/Market/ItemActions";
    import {getReloadMessage} from "@Content/Modules/Market/loadError";
    import OtherAccountError from "@Content/Modules/Market/OtherAccountError";
    import MarketBids from "@Content/Modules/Market/MarketBids";
    import getSavedMarket, {NothingSaved, type SavedMarket} from "@Content/Modules/Market/savedMarket";
    import {hasKnownFees} from "@Content/Modules/Market/profit";
    import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
    import type UserInterface from "@Content/Modules/User/UserInterface";
    import BulkReview from "@Content/Features/Community/Inventory/ManageItems/BulkReview.svelte";
    import SelectionBar from "@Content/Features/Community/Inventory/ManageItems/SelectionBar.svelte";
    import {
        canSelect, countSelected, withCopies, withoutMissing, type BulkAction, type Selection
    } from "@Content/Features/Community/Inventory/ManageItems/bulk";
    import withoutAsset from "@Background/Modules/Inventory/withoutAsset";
    import DuplicateRows from "@Content/Features/Community/Inventory/ManageItems/DuplicateRows.svelte";
    import DuplicateSummary from "@Content/Features/Community/Inventory/ManageItems/DuplicateSummary.svelte";
    import getDuplicateValues, {getSetValue, sortByValue} from "@Content/Features/Community/Inventory/ManageItems/duplicateValues";
    import PackList from "@Content/Features/Community/Inventory/ManageItems/PackList.svelte";
    import {getLastPrice, getUnpriced} from "@Content/Features/Community/Inventory/ManageItems/gameValues";
    import getOldest from "@Content/Features/Community/Inventory/ManageItems/oldest";
    import getOwnedPacks from "@Content/Features/Community/Inventory/ManageItems/packValues";
    import SetValueNote from "@Content/Features/Community/Inventory/ManageItems/SetValueNote.svelte";
    import GroupHeader from "@Content/Features/Community/Inventory/ManageItems/GroupHeader.svelte";
    import ValueTab from "@Content/Features/Community/Inventory/ManageItems/ValueTab.svelte";
    import ItemTile from "@Content/Features/Community/Inventory/ManageItems/ItemTile.svelte";
    import ShowFilter from "@Content/Features/Community/Inventory/ManageItems/ShowFilter.svelte";
    import TypeFilter from "@Content/Features/Community/Inventory/ManageItems/TypeFilter.svelte";
    import {
        countForTotal, countUnknownLevels, filterItems, filterTypes, findDuplicates, getOwnedCards, getTypes, groupItems, limitGroups, type ItemFilter, type SortBy
    } from "@Content/Features/Community/Inventory/ManageItems/itemList";
    import compareWithGems from "@Content/Features/Community/Inventory/ManageItems/worthMoreAsGems";
    import Modal from "@Core/Modals/Contained/Modal.svelte";
    import ErrorParser from "@Core/Errors/ErrorParser";
    import {onMount, tick, untrack} from "svelte";

    const PageSize = 200;
    const MaxAge = 5 * 60 * 1000; // someone can accept a trade offer at any time

    interface Props {
        user: UserInterface,
        onclose: () => void
    }

    let { user, onclose }: Props = $props();

    let summary = $state.raw<InventorySummary|null>(null);
    let savedLevels: BadgeLevelMap = $state.raw({});
    let setSizes: Map<number, number> = $state.raw(new Map());
    let panel = $state() as HTMLElement;
    let isLoading: boolean = $state(false);
    let error: string|null = $state(null);

    let prices: ItemPriceMap = $state.raw({});
    let savedGems: SavedGems = $state.raw({saved: {}, listGems: {}, cardGems: {}});
    let sackPrice: number|null = $state(null);
    const canCompare = hasKnownFees(CurrencyManager.storeCurrency);

    let market: SavedMarket = $state.raw(NothingSaved);

    let tab: "items"|"duplicates"|"packs"|"value" = $state("items");
    let selection: Selection = $state.raw(new Map());
    let action: BulkAction|null = $state(null);
    let isBusy: boolean = $state(false);
    let review: BulkReview|undefined = $state();

    let sortBy: SortBy = $state("game");
    let duplicatesBy: "game"|"value" = $state("game");
    let shownTypes: string[] = $state([]); // of duplicates, empty for all
    let filter: ItemFilter = $state({
        search: "",
        types: [],
        foilOnly: false,
        tradableOnly: false,
        marketableOnly: false,
        moreAsGemsOnly: false
    });
    let limit: number = $state(PageSize);

    const items = $derived(summary?.items ?? []);
    const levels = $derived(addUnmade(savedLevels, items, user.steamId));
    // What was used while the items loaded can still be in them
    const readAt = $derived(summary?.startedAt ?? summary?.loadedAt ?? 0);
    // A card counts with the gems of another card of its game, which Steam gives the same
    const gemValues = $derived(resolveGemValues(items, savedGems.saved, savedGems.listGems, savedGems.cardGems).values);
    const types = $derived(getTypes(items));
    const requests = $derived(summary ? getItemRequests(summary, {}) : 0);

    const comparison = $derived(compareWithGems(canCompare ? items : [], prices, gemValues, sackPrice));
    const listed = $derived(filterItems(items, filter, comparison.worthMore));
    const groups = $derived(groupItems(listed, sortBy));

    const allDuplicates = $derived(findDuplicates(items, readAt, levels));
    const duplicateTypes = $derived(getTypes(allDuplicates.map(({item}) => item)));
    const duplicates = $derived(filterTypes(allDuplicates, shownTypes));
    const duplicateValues = $derived(getDuplicateValues(canCompare ? duplicates : [], prices, market));
    const duplicateGroups = $derived.by(() => {
        const groups = groupItems(duplicates, "game");
        return duplicatesBy === "value" ? sortByValue(groups, duplicateValues) : groups;
    });
    const packs = $derived(getOwnedPacks(items, market, setSizes));
    const worthMoreOpened = $derived(new Map(canCompare
        ? packs.filter(({best}) => best === "open").map(({item, loadedAt}) => [item.hash, getOldest(Object.values(loadedAt))] as const)
        : []));
    const unknownGames = $derived(countUnknownLevels(items, levels));
    const isComparing = $derived(filter.moreAsGemsOnly && canCompare);
    // The comparison with gems only uses current prices, the tiles also show older ones
    const unpricedItems = $derived(getUnpriced(filterItems(items, {...filter, moreAsGemsOnly: false}).map(({item}) => item), prices, isComparing ? {} : market.prices));
    const unpricedDuplicates = $derived(duplicates.map(({item}) => item).filter(item => canCompare
        ? duplicateValues.get(item.hash)?.needsPrice
        : prices[item.hash] === undefined && item.assets.some(({isMarketable}) => isMarketable)));

    const total = $derived(tab === "items" ? listed.length : duplicates.length);
    const selectedCopies = $derived(countSelected(items, selection));
    const extraAfterOne = $derived(duplicates
        .filter(({item}) => canSelect(item))
        .map(({item, extra}): [string, number] => [item.hash, extra]));
    const extraAfterBadge = $derived(duplicates
        .filter(({item}) => canSelect(item))
        .map(({item, extraAfterBadge: extra}): [string, number] => [item.hash, typeof extra === "number" ? extra : 0]));

    const totalCopies = $derived(listed.reduce((sum, entry) => sum + countForTotal(entry), 0));

    $effect(() => {
        // Start from the top whenever something else is listed
        void [tab, sortBy, duplicatesBy, shownTypes, filter.search, filter.types, filter.foilOnly, filter.tradableOnly, filter.marketableOnly, filter.moreAsGemsOnly];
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
        if (e instanceof OtherAccountError) {
            return "You signed in to another account since this page opened. Reload the page to see its items.";
        }
        return getReloadMessage() ?? "Couldn't load your inventory. Wait a minute, then try again.";
    }

    async function loadSackPrice(): Promise<void> {
        const sack = await MarketBids.getSavedSack();
        sackPrice = sack && sack.lowestListing > 0 && sack.currency === CurrencyManager.storeCurrency ? sack.lowestListing : null;
    }

    async function loadSaved(): Promise<void> {
        await loadSackPrice();
        [savedLevels, setSizes, prices, savedGems, market] = await Promise.all([
            BadgeLevels.getSaved(user.steamId),
            CardSets.getSavedSizes(),
            ItemPrices.getSaved(),
            GemValues.getSaved(),
            getSavedMarket(user.steamId)
        ]);
    }

    const priceLoad = new PriceLoad({onload: loadSaved});
    const levelsLoad = new BadgeLevelsLoad({user: untrack(() => user), onload: loadSaved});

    // The keyboard would end up in Steam's page when the button that was just used is gone
    $effect(() => {
        void [action, selection, isBusy, tab, isLoading, limit];
        tick().then(() => {
            if (document.activeElement === document.body) {
                panel?.focus();
            }
        });
    });

    /** Closing while something is being sold stops it first, so that the result can be seen */
    function close(): void {
        if (isBusy && review) {
            review.stop();
        } else {
            onclose();
        }
    }

    function select(changes: Array<[string, number]>): void {
        selection = withCopies(selection, changes);
    }

    async function dropExpiredPrices(): Promise<void> {
        await loadSackPrice(); // expires on its own
        const saved = await ItemPrices.getSaved();
        if (Object.keys(prices).some(hash => !(hash in saved))) {
            await loadSaved();
        }
    }

    // Items can be traded or used for a badge on other pages. The list was saved before this one opened, or before the user came back.
    let returnedAt = Date.now();

    async function loadItems(refresh: boolean): Promise<void> {
        const old = items;
        try {
            summary = await InventoryApiFacade.getItems(user.steamId, refresh);
        } catch (e) {
            if (e instanceof OtherAccountError) {
                // The prices, fees and badge levels here are of the account the page was opened with
                summary = null;
                selection = new Map();
                action = null; // an open review goes away with its own message, so it's shown here
                isBusy = false;
                error = getErrorMessage(e);
            }
            throw e;
        }
        selection = withoutMissing(selection, old, summary.items);
    }

    async function checkItems(): Promise<void> {
        if (readAt < returnedAt || readAt < Date.now() - MaxAge) {
            const since = returnedAt;
            try {
                await loadItems(true);
                if (readAt < since) {
                    await loadItems(true); // the first one was started by another tab, before the user came back
                }
            } catch (e) {
                console.error(e);
                throw new Error(getErrorMessage(e));
            }
        }
    }

    async function load(refresh: boolean): Promise<void> {
        isLoading = true;
        error = null;
        try {
            await loadItems(refresh);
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
                    || target instanceof HTMLSelectElement
                    || e.defaultPrevented); // the list of types was open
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
        const returned = () => {
            returnedAt = Date.now();
        };
        window.addEventListener("focus", returned);
        document.addEventListener("visibilitychange", returned);
        const timer = setInterval(() => dropExpiredPrices().catch(e => console.error(e)), 60 * 1000);
        return () => {
            clearInterval(timer);
            document.removeEventListener("visibilitychange", handler);
            document.removeEventListener("visibilitychange", returned);
            window.removeEventListener("focus", returned);
            returnKeyboard();
        };
    });
</script>


<Modal title="Manage items" showClose oncancel={close}>
    <div class="panel" tabindex="-1" bind:this={panel}>
        <LoadJobBar />
        <div class="bar">
            <div class="tabs" class:covered={action !== null} role="tablist">
                <button type="button" role="tab" aria-selected={tab === "items"} onclick={() => tab = "items"}>Items</button>
                <button type="button" role="tab" aria-selected={tab === "duplicates"} onclick={() => tab = "duplicates"}>Duplicates</button>
                <button type="button" role="tab" aria-selected={tab === "packs"} onclick={() => tab = "packs"}>Packs</button>
                <button type="button" role="tab" aria-selected={tab === "value"} onclick={() => tab = "value"}>Value</button>
            </div>
            <div class="status">
                {#if isLoading}
                    <span role="status">Loading your inventory, about 5 seconds for every 2,000 items.</span>
                {:else}
                    {#if summary}<span>Loaded {formatTime(summary.loadedAt)}</span>{/if}
                    <button type="button" class="btn_grey_grey btn_small" class:btn_disabled={isBusy} disabled={isBusy}
                            onclick={() => load(summary !== null)}>
                        <span>{summary ? `Refresh (about ${requests} ${requests === 1 ? "request" : "requests"})` : "Load items (1 request for every 2,000)"}</span>
                    </button>
                {/if}
            </div>
        </div>

        {#if error}
            <div class="error" role="alert">{error}</div>
        {/if}

        {#if summary}
            {#if action}
                <BulkReview {user} {action} {items} {selection} {setSizes} {prices} {isLoading} bind:isBusy bind:this={review}
                            oncheck={checkItems}
                            onprices={loaded => prices = loaded}
                            oncopies={(hash, copies) => select([[hash, copies]])}
                            ongone={({item, assetId}) => {
                                select([[item.hash, (selection.get(item.hash) ?? 1) - 1]]);
                                summary = summary && {...summary, items: withoutAsset(summary.items, assetId)};
                            }}
                            onback={() => {
                                action = null;
                                loadSaved().catch(e => console.error(e)); // gem values could have been loaded
                            }} />
            {:else if tab === "items"}
                <div class="filters">
                    <input type="search" placeholder="Search by item or game" aria-label="Search by item or game" bind:value={filter.search}>
                    <TypeFilter {types} bind:selected={filter.types} />
                    <ShowFilter bind:filter {canCompare} />
                    <label>Sort by
                        <select bind:value={sortBy}>
                            <option value="game">Game</option>
                            <option value="type">Type</option>
                            <option value="copies">Copies</option>
                        </select>
                    </label>
                </div>

                {#if filter.moreAsGemsOnly && comparison.notCompared > 0}
                    <div class="summary">
                        {comparison.notCompared.toLocaleString("en-US")} {comparison.notCompared === 1 ? "item" : "items"} not compared yet.
                        Gem values load in Review gems.
                    </div>
                {/if}

                <div class="summary">
                    {listed.length.toLocaleString("en-US")} different {listed.length === 1 ? "item" : "items"}, {totalCopies.toLocaleString("en-US")} counting copies
                </div>
                <PriceLoadBox {priceLoad} unpriced={unpricedItems} {prices} {setSizes} needsSack={isComparing && sackPrice === null} />

                {#each limitGroups(groups, limit) as group (group.key)}
                    <section>
                        {#if group.title}
                            <GroupHeader {user} title={group.title} appid={group.appid} {levels} {setSizes}
                                         owned={group.appid === null ? [] : getOwnedCards(items, group.appid)}
                                         onload={loadSaved} />
                        {/if}
                        <div class="tiles">
                            {#each group.items as {item, copies} (item.hash)}
                                {@const price = getLastPrice(item.hash, prices, market.prices)}
                                <ItemTile {item} {copies} price={price?.value} priceAt={price?.loadedAt ?? null} isWorthMoreAsGems={comparison.worthMore.has(item.hash)}
                                          isWorthMoreOpened={worthMoreOpened.has(item.hash)} openedAt={worthMoreOpened.get(item.hash) ?? null} showGame={sortBy !== "game"}
                                          isSelected={selection.has(item.hash)} onselect={n => select([[item.hash, n]])} />
                            {/each}
                        </div>
                    </section>
                {:else}
                    {#if items.length === 0}
                        <p>You don't have any Steam items.</p>
                    {:else if !filter.moreAsGemsOnly || comparison.notCompared === 0}
                        <p>No items match. Clear a filter to see more.</p>
                    {/if}
                {/each}
            {:else if tab === "duplicates"}

                {#if allDuplicates.length > 0}

                    <div class="filters extras">
                        {#if canCompare}
                            <label>Sort by
                                <select bind:value={duplicatesBy}>
                                    <option value="game">Game</option>
                                    <option value="value">Value of the extra copies</option>
                                </select>
                            </label>
                        {/if}
                        {#if duplicateTypes.length > 1}<TypeFilter types={duplicateTypes} bind:selected={shownTypes} />{/if}
                    </div>
                {/if}
                {#if duplicates.length > 0 || unknownGames > 0}
                    <div class="summary"><DuplicateSummary values={duplicateValues} {extraAfterOne} {extraAfterBadge} {unknownGames} {levelsLoad} onselect={select} /></div>
                {/if}
                <PriceLoadBox {priceLoad} unpriced={unpricedDuplicates} {prices} {setSizes} />
                {#each limitGroups(duplicateGroups, limit) as group (group.key)}
                    {@const setValue = canCompare && group.appid !== null ? getSetValue(items, group.appid, setSizes.get(group.appid), levels[group.appid]?.level, market) : null}
                    <section>
                        <GroupHeader {user} title={group.title} appid={group.appid} {levels} {setSizes}
                                     owned={group.appid === null ? [] : getOwnedCards(items, group.appid)} onload={loadSaved} />
                        {#if setValue}<SetValueNote value={setValue} />{/if}
                        <DuplicateRows items={group.items} values={duplicateValues} {selection} onselect={(hash, copies) => select([[hash, copies]])} />
                    </section>
                {:else}
                    <p>You don't have any duplicates.</p>
                {/each}
            {/if}

            <!-- These stay in the page, prices keep loading while another tab is open -->
            <div hidden={tab !== "value" || action !== null}>
                <ValueTab {items} {setSizes} {prices} kept={market.prices} {priceLoad} />
            </div>
            <div hidden={tab !== "packs" || action !== null}>
                <PackList {packs} {market} {setSizes} {levels} profileUrl={user.profileUrl} {selection} onselect={select} onload={loadSaved} />
            </div>

            {#if action === null && (tab === "items" || tab === "duplicates") && total > limit}
                <button type="button" class="btn_grey_grey btn_medium more" onclick={() => limit += PageSize}>
                    <span>Show {Math.min(PageSize, total - limit)} more</span>
                </button>
            {/if}

            {#if action === null && selectedCopies > 0}
                <SelectionBar count={selectedCopies} {items} {selection} steamId={user.steamId} onreview={kind => action = kind} onclear={() => selection = new Map()} />
            {/if}
        {/if}
    </div>
</Modal>


<style>
    .panel {
        width: min(1100px, calc(100vw - 160px));
        min-height: calc(100vh - 230px); /* the same for every tab */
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

    .tabs.covered {
        visibility: hidden; /* a review takes the place of the tabs */
    }

    .extras {
        margin-bottom: 20px;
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

    .error {
        margin-bottom: 12px;
        padding: 10px;
        border: 1px solid #ff7b7b;
        border-radius: 3px;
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
