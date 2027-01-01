<script lang="ts">
    import {onMount} from "svelte";
    import type {BadgeLoads} from "@Content/Features/Community/Badges/badgeLoads.svelte";
    import type {BadgeGame} from "@Content/Features/Community/Badges/FMarketStatus";
    import GameMarkets from "@Content/Modules/Market/GameMarkets";
    import ItemPrices, {PacksPerSearch} from "@Content/Modules/Market/ItemPrices";
    import MarketBids from "@Content/Modules/Market/MarketBids";
    import JobFollower from "@Content/Modules/LoadJobs/JobFollower.svelte";
    import type {LoadTask} from "@Content/Modules/LoadJobs/types";

    interface Props {
        loads: BadgeLoads|null, // on the user's own list, the button for everything else does this as well
        getGames: () => Promise<BadgeGame[]>,
        onmark: (markets: Map<number, boolean>) => number,
        onpage: (handler: () => void) => void
    }

    let {loads, getGames, onmark, onpage}: Props = $props();

    const CommunityAppid = 753;

    let games: BadgeGame[] = $state.raw([]);
    let markets: Map<number, boolean> = $state.raw(new Map());
    let unlisted: Set<number> = $state.raw(new Set()); // no booster packs for sale
    let missing: Set<string> = $state.raw(new Set());
    let marked: number = $state(0); // badges, a game can have a normal and a foil one
    let hasChecked: boolean = $state(false); // on this page
    let isLoaded: boolean = $state(false);

    const follower = new JobFollower({
        sources: ["closedMarkets", "badgeUpdate"],
        onchange: () => refresh(),
        onend: () => {
            hasChecked = true;
        },
        getFailure: () => "Couldn't check all markets. Wait a minute, then try again."
    });
    const error = $derived(follower.error ?? follower.limit);

    const unknown = $derived(games.filter(({appid}) => !markets.has(appid)));
    const unsearched = $derived(unknown.filter(({appid}) => !unlisted.has(appid)));
    const searched = $derived(unknown.filter(({appid}) => unlisted.has(appid)));
    // Packs of renamed games keep the old name, for those it takes the name of a card. That isn't always known to Steam either.
    const unchecked = $derived(searched.filter(game => !missing.has(getHash(game))
        || !Array.from(missing).some(hash => parseInt(hash) === game.appid && hash !== getHash(game))));
    // The search finds the games that are open, many at a time. Only the rest need a request each.
    const requests = $derived(unsearched.length > 0 ? Math.ceil(unsearched.length / PacksPerSearch) : unchecked.length);

    function getHash({appid, name}: BadgeGame): string {
        return `${appid}-${name} Booster Pack`;
    }

    function getCheckText(): string {
        const count = unsearched.length || unchecked.length;
        const game = count === 1 ? "game" : "games";
        return `Check ${count} ${unsearched.length > 0 ? game : `more ${game}`} for ${count === 1 ? "a closed market" : "closed markets"}`;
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
        marked = onmark(saved);
        if (loads) {
            loads.markets = requests > 0 ? {text: getCheckText(), tasks: getTasks()} : null;
        }
    }

    /** The search finds the games that are open, so that comes first. The rest get a button of their own after it. */
    function getTasks(): LoadTask[] {
        if (unsearched.length === 0) {
            return unchecked.map(game => missing.has(getHash(game))
                ? {type: "cardStatus", appid: game.appid, url: game.url}
                : {type: "status", hash: getHash(game)});
        }
        const packs = unsearched.map(game => ({appid: game.appid, hash: getHash(game)}));
        return Array.from({length: Math.ceil(packs.length / PacksPerSearch)}, (_, i) => (
            {type: "packs", packs: packs.slice(i * PacksPerSearch, (i + 1) * PacksPerSearch)}
        ));
    }

    function load(): void {
        follower.start({source: "closedMarkets", what: "markets", verb: "check"}, getTasks);
    }

    onMount(() => {
        const update = () => {
            if (!follower.isLoading) {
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


{#if !loads && isLoaded && (games.length > 0 || marked > 0)}
    <div class="bar as-market-status">
        {#if follower.isLoading}
            <span role="status" {@attach follower.control}>{follower.progress}</span>
            <button type="button" class="btn_grey_black btn_small_thin" onclick={() => follower.stop()}><span>Stop</span></button>
        {:else}
            {#if marked === 0 && unknown.length === 0 && hasChecked}
                <span>No closed markets on this page.</span>
            {/if}
            {#if requests > 0}
                <button type="button" class="btn_grey_black btn_small_thin" onclick={load}><span>
                    {getCheckText()}
                    ({requests} {requests === 1 ? "request" : "requests"})
                </span></button>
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
