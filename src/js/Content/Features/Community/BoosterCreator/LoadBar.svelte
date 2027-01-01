<script lang="ts">
    import JobFollower from "@Content/Modules/LoadJobs/JobFollower.svelte";
    import type {LoadSource, LoadTask} from "@Content/Modules/LoadJobs/types";
    import SteamQueue, {RateLimitError} from "@Content/Modules/Market/SteamQueue";
    import {onMount, untrack} from "svelte";

    interface Props {
        step: string|null, // what's loaded next, null when there's nothing left
        what?: string, // the same with how many there are, for the button
        requests: number,
        delay: number, // between requests, in milliseconds
        note?: string,
        leftOut?: string, // about the packs the button doesn't load yet
        source: LoadSource,
        getTasks: (step: string) => LoadTask[],
        games?: number, // shown as the progress, when nobody knows how many requests it takes
        prepare?: (signal: AbortSignal) => Promise<boolean>, // before those, false when it can't go on
        keepSack?: boolean,
        onchange?: (skipped: string[]) => Promise<void>, // there's more to show. With the items whose sales failed to load.
        onloaded: () => Promise<void>, // also after it was stopped or failed
        getError?: (e: unknown) => string|null, // its own message for some errors
        isLoading?: boolean
    }

    let { step, what = step ?? "", requests, delay, note = "", leftOut = "", source, getTasks, games, prepare, keepSack = false, onchange, onloaded, getError, isLoading = $bindable(false) }: Props = $props();

    let limitedUntil: number|null = $state(null); // saved, so it's still known after a reload

    const duration = $derived.by(() => {
        const minutes = Math.round(requests * delay / 60_000);
        return minutes < 2 ? "" : `, about ${minutes} minutes`;
    });

    const follower = new JobFollower({
        sources: untrack(() => [source]),
        onchange: async job => onchange?.(job?.skipped ?? []),
        onend: async() => {
            await refresh();
            await onloaded();
        },
        getFailure: (e, job) => getError?.(e) ?? `Couldn't load ${requests === 1 ? "the" : "all"} ${job?.what ?? step}. Wait a minute, then try again.`
    });

    $effect(() => {
        isLoading = follower.isLoading;
    });

    function onclick(): void {
        if (isLoading) {
            follower.stop();
        } else if (step) {
            const current = step;
            follower.start(
                {source, what: current, keepSack, ...games ? {games: {left: games, total: games}} : {}},
                () => getTasks(current), prepare
            );
        }
    }

    async function refresh(): Promise<void> {
        try {
            limitedUntil = await SteamQueue.getLimitedUntil();
        } catch (e) {
            console.error(e);
        }
    }

    onMount(() => {
        refresh();
        document.addEventListener("visibilitychange", refresh);
        const interval = setInterval(refresh, 60 * 1000);
        return () => {
            clearInterval(interval);
            document.removeEventListener("visibilitychange", refresh);
        };
    });
</script>


<div class="bar" {@attach follower.control}>
    <!-- One button for all steps, the keyboard focus would be lost if it was replaced -->
    <button type="button" class="btn_medium {isLoading ? "btn_grey_grey" : "btn_darkblue_white_innerfade"}"
            class:btn_disabled={!isLoading && !step} aria-disabled={!isLoading && !step} {onclick}>
        <span>
            {#if isLoading}
                Stop
            {:else if step}
                Load {what} ({requests.toLocaleString("en-US")} {requests === 1 ? "request" : "requests"}{duration})
            {:else}
                All loaded
            {/if}
        </span>
    </button>
    <span role="status">
        {#if follower.progress}
            {follower.progress}
        {:else}
            {note}
        {/if}
    </span>
</div>

<!-- It's about the step on the button, and that one says Stop during a load -->
{#if leftOut && step && !isLoading}
    <p class="left-out">{leftOut}</p>
{/if}

{#if limitedUntil !== null && !isLoading}
    <div class="error" role="alert">{new RateLimitError(limitedUntil).message}</div>
{:else if follower.error}
    <div class="error" role="alert">{follower.error}</div>
{/if}


<style>
    .bar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px 16px;
        margin-bottom: 12px;
    }

    .left-out {
        margin: 0 0 12px;
        color: #acb2b8;
    }

    .error {
        margin-bottom: 12px;
        padding: 10px 12px;
        border: 1px solid #bf4e39;
        border-radius: 3px;
        background: #1f1211;
        color: #ef806c;
    }
</style>
