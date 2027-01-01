<script lang="ts">
    import {onMount} from "svelte";
    import type {BadgeGame} from "@Content/Features/Community/Badges/FMarketStatus";
    import GameMarkets from "@Content/Modules/Market/GameMarkets";
    import ItemPrices, {PacksPerSearch} from "@Content/Modules/Market/ItemPrices";
    import MarketBids, {ItemNotFoundError} from "@Content/Modules/Market/MarketBids";
    import MarketStatus from "@Content/Modules/Market/MarketStatus";
    import {RateLimitError} from "@Content/Modules/Market/SteamQueue";
    import {getLoadError} from "@Content/Modules/Market/loadError";
    import LocalStorage from "@Core/Storage/LocalStorage";

    interface Props {
        getGames: () => Promise<BadgeGame[]>,
        onmark: (closed: Set<number>) => number,
        onhide: (isHidden: boolean) => void,
        onpage: (handler: () => void) => void
    }

    let {getGames, onmark, onhide, onpage}: Props = $props();

    const CommunityAppid = 753;
    const RequestDelay = 2000; // there can be a lot of them

    let games: BadgeGame[] = $state.raw([]);
    let markets: Map<number, boolean> = $state.raw(new Map());
    let unlisted: Set<number> = $state.raw(new Set()); // no booster packs for sale
    let missing: Set<string> = $state.raw(new Set());
    let marked: number = $state(0); // badges, a game can have a normal and a foil one
    let isHidden: boolean = $state(true);
    let hasChecked: boolean = $state(false); // on this page
    let isLoaded: boolean = $state(false);
    let progress: string|null = $state(null);
    let error: string|null = $state(null);
    let abort: AbortController|null = null;

    const closed = $derived(games.filter(({appid}) => markets.get(appid) === false));
    const unknown = $derived(games.filter(({appid}) => !markets.has(appid)));
    const unsearched = $derived(unknown.filter(({appid}) => !unlisted.has(appid)));
    const unchecked = $derived(unknown.filter(game => unlisted.has(game.appid) && !missing.has(getHash(game))));
    const unnamed = $derived(unknown.filter(game => unlisted.has(game.appid) && missing.has(getHash(game))));
    // The search finds the games that are open, many at a time. Only the rest need a request each.
    const requests = $derived(unsearched.length > 0 ? Math.ceil(unsearched.length / PacksPerSearch) : unchecked.length);

    function getHash({appid, name}: BadgeGame): string {
        return `${appid}-${name} Booster Pack`;
    }

    function getToggleText(): string {
        const isOne = marked === 1;
        const badges = `${marked} ${isOne ? "badge" : "badges"}`;
        return `${isHidden ? "Show" : "Hide"} ${badges} with ${isOne ? "a closed market" : "closed markets"}`;
    }

    function getCheckText(): string {
        const count = unsearched.length || unchecked.length;
        const game = count === 1 ? "game" : "games";
        return `Check ${count} ${unsearched.length > 0 ? game : `more ${game}`} for ${count === 1 ? "a closed market" : "closed markets"}`;
    }

    async function refresh(): Promise<void> {
        const [list, saved, packs, notFound, isShown] = await Promise.all([
            getGames(),
            GameMarkets.getSaved(),
            ItemPrices.getSavedPacks(),
            MarketBids.getAllMissing(CommunityAppid),
            LocalStorage.get("show_closed_badges")
        ]);
        games = list;
        markets = saved;
        unlisted = new Set(Array.from(packs).filter(([, {value}]) => value === null).map(([appid]) => appid));
        missing = new Set(notFound);
        isHidden = !isShown;
        isLoaded = true;
        onhide(isHidden);
        marked = onmark(new Set(closed.map(({appid}) => appid)));
    }

    async function load(): Promise<void> {
        const controller = new AbortController();
        const {signal} = controller;
        const total = requests;
        abort = controller;
        error = null;
        try {
            if (unsearched.length > 0) {
                const list = unsearched;
                for (let i = 0; i < total; i++) {
                    signal.throwIfAborted();
                    progress = `Checking, request ${i + 1} of ${total}`;
                    const batch = list.slice(i * PacksPerSearch, (i + 1) * PacksPerSearch);
                    await ItemPrices.loadPacks(batch.map(game => ({appid: game.appid, hash: getHash(game)})), {delay: RequestDelay, signal});
                    await refresh();
                }
            } else {
                for (const [i, game] of unchecked.entries()) {
                    signal.throwIfAborted();
                    progress = `Checking, request ${i + 1} of ${total}`;
                    try {
                        await MarketStatus.getSavedOrFetch(CommunityAppid, getHash(game), {delay: RequestDelay, signal});
                    } catch (e) {
                        if (!(e instanceof ItemNotFoundError)) { // renamed games' packs keep their old name
                            throw e;
                        }
                    }
                    await refresh();
                }
            }
        } catch (e) {
            if (e instanceof RateLimitError || !signal.aborted) {
                console.error(e);
                error = getLoadError(e, "Couldn't check all games. Wait a minute, then try again.");
            }
        }
        await refresh().catch(e => console.error(e));
        progress = null;
        hasChecked = true;
        abort = null;
    }

    function stop(): void {
        abort?.abort();
        progress = "Stopping";
    }

    async function toggle(): Promise<void> {
        isHidden = !isHidden;
        onhide(isHidden);
        await LocalStorage.set("show_closed_badges", !isHidden);
    }

    onMount(() => {
        const update = () => {
            if (!abort) {
                refresh().catch(e => console.error(e));
            }
        };
        const onvisible = () => {
            if (document.visibilityState === "visible") {
                update();
            }
        };
        update();
        onpage(update);
        document.addEventListener("visibilitychange", onvisible); // badge pages in other tabs save it too
        return () => document.removeEventListener("visibilitychange", onvisible);
    });
</script>


{#if isLoaded && (games.length > 0 || marked > 0)}
    <div class="bar as-market-status">
        {#if progress}
            <span role="status">{progress}</span>
            <button type="button" class="btn_grey_black btn_small_thin" onclick={stop}><span>Stop</span></button>
        {:else}
            {#if marked > 0}
                <button type="button" class="btn_grey_black btn_small_thin" onclick={toggle}><span>{getToggleText()}</span></button>
            {:else if unknown.length === 0 && hasChecked}
                <span>No closed markets on this page.</span>
            {/if}
            {#if requests > 0}
                <button type="button" class="btn_grey_black btn_small_thin" onclick={load}><span>
                    {getCheckText()}
                    ({requests} {requests === 1 ? "request" : "requests"})
                </span></button>
            {:else if unnamed.length > 0 && hasChecked}
                <span>Open {unnamed.length === 1 ? "this badge page to check its market" : "these badge pages to check their markets"}: {unnamed.map(({name}) => name).join(", ")}.</span>
            {/if}
        {/if}
        {#if error}
            <span role="alert">{error}</span>
        {/if}
    </div>
{/if}


<style>
    .bar {
        display: contents; /* .as-badge-bar has the layout */
    }

    [role="alert"] {
        color: #ff9c8f;
    }
</style>
