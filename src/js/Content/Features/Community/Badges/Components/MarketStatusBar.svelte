<script lang="ts">
    import {onMount} from "svelte";
    import type {BadgeGame} from "@Content/Features/Community/Badges/FMarketStatus";
    import GameMarkets from "@Content/Modules/Market/GameMarkets";
    import ItemPrices from "@Content/Modules/Market/ItemPrices";
    import MarketBids, {ItemNotFoundError} from "@Content/Modules/Market/MarketBids";
    import MarketStatus from "@Content/Modules/Market/MarketStatus";
    import {RateLimitError} from "@Content/Modules/Market/SteamQueue";
    import SmallSteamButton from "@Content/Steam/SmallSteamButton.svelte";

    interface Props {
        getGames: () => Promise<BadgeGame[]>,
        onmark: (closed: Set<number>) => void,
        onpage: (handler: () => void) => void
    }

    let {getGames, onmark, onpage}: Props = $props();

    const CommunityAppid = 753;
    const GamesPerSearch = 30;
    const RequestDelay = 2000; // there can be a lot of them

    let games: BadgeGame[] = $state.raw([]);
    let markets: Map<number, boolean> = $state.raw(new Map());
    let unlisted: Set<number> = $state.raw(new Set()); // no booster packs for sale
    let missing: Set<string> = $state.raw(new Set());
    let isLoaded: boolean = $state(false);
    let progress: string|null = $state(null);
    let error: string|null = $state(null);
    let abort: AbortController|null = null;

    const closed = $derived(games.filter(({appid}) => markets.get(appid) === false));
    const unknown = $derived(games.filter(({appid}) => !markets.has(appid)));
    const unsearched = $derived(unknown.filter(({appid}) => !unlisted.has(appid)));
    const unchecked = $derived(unknown.filter(game => unlisted.has(game.appid) && !missing.has(getHash(game))));
    const unnamed = $derived(unknown.filter(game => unlisted.has(game.appid) && missing.has(getHash(game))));
    // The search finds the games that are open, 30 at a time. Only the rest need a request each.
    const requests = $derived(unsearched.length > 0 ? Math.ceil(unsearched.length / GamesPerSearch) : unchecked.length);

    function getHash({appid, name}: BadgeGame): string {
        return `${appid}-${name} Booster Pack`;
    }

    async function refresh(): Promise<void> {
        const [list, saved, packs, notFound] = await Promise.all([
            getGames(),
            GameMarkets.getSaved(),
            ItemPrices.getSavedPacks(),
            MarketBids.getAllMissing(CommunityAppid)
        ]);
        games = list;
        markets = saved;
        unlisted = new Set(Array.from(packs).filter(([, {value}]) => value === null).map(([appid]) => appid));
        missing = new Set(notFound);
        isLoaded = true;
        onmark(new Set(closed.map(({appid}) => appid)));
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
                    const batch = list.slice(i * GamesPerSearch, (i + 1) * GamesPerSearch);
                    await ItemPrices.loadPacks(batch.map(game => ({appid: game.appid, hash: getHash(game)})), RequestDelay, signal);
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
            if (e instanceof RateLimitError) {
                error = e.message;
            } else if (!signal.aborted) {
                console.error(e);
                error = "Couldn't check all games. Wait a minute, then try again.";
            }
        }
        await refresh().catch(e => console.error(e));
        progress = null;
        abort = null;
    }

    function stop(): void {
        abort?.abort();
        progress = "Stopping";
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


{#if isLoaded && games.length > 0}
    <div class="bar">
        {#if progress}
            <span role="status">{progress}</span>
            <SmallSteamButton onclick={stop}>Stop</SmallSteamButton>
        {:else}
            {#if closed.length > 0}
                <span>{closed.length} {closed.length === 1 ? "game" : "games"} here can't be bought or sold on the market.</span>
            {:else if unknown.length === 0}
                <span>All games here can be bought and sold on the market.</span>
            {/if}
            {#if requests > 0}
                <SmallSteamButton onclick={load}>
                    {unsearched.length > 0 ? "Find closed markets" : `Check ${unchecked.length} more ${unchecked.length === 1 ? "game" : "games"}`}
                    ({requests} {requests === 1 ? "request" : "requests"})
                </SmallSteamButton>
            {:else if unnamed.length > 0}
                <span>{unnamed.length} {unnamed.length === 1 ? "game" : "games"} couldn't be checked by name. Open {unnamed.length === 1 ? "its badge page" : "their badge pages"} to check: {unnamed.map(({name}) => name).join(", ")}.</span>
            {/if}
        {/if}
        {#if error}
            <span role="alert">{error}</span>
        {/if}
    </div>
{/if}


<style>
    .bar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px 12px;
        clear: both;
        margin: 8px 0;
        font-size: 13px;
        color: #c6d4df;
    }

    [role="alert"] {
        color: #ff9c8f;
    }
</style>
