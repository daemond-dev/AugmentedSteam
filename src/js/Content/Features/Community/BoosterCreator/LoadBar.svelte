<script lang="ts">
    import {closeEnd, getJob, loads, registerControl, startLoadJob, stopLoadJob} from "@Content/Modules/LoadJobs/LoadJobs.svelte";
    import {getProgress, isFirst} from "@Content/Modules/LoadJobs/texts";
    import type {LoadJob, LoadSource, LoadTask} from "@Content/Modules/LoadJobs/types";
    import {getReloadMessage} from "@Content/Modules/Market/loadError";
    import SteamQueue, {RateLimitError} from "@Content/Modules/Market/SteamQueue";
    import {onDestroy, onMount, untrack} from "svelte";

    interface Props {
        step: string|null, // what's loaded next, null when there's nothing left
        what?: string, // the same with how many there are, for the button
        requests: number,
        delay: number, // between requests, in milliseconds
        note?: string,
        leftOut?: string, // about the packs the button doesn't load yet
        load?: (signal: AbortSignal, report: (text: string) => void) => Promise<void>, // one that ends with the page
        // One that goes on on other pages has these instead
        source?: LoadSource,
        getTasks?: () => LoadTask[],
        keepSack?: boolean,
        onchange?: (skipped: string[]) => Promise<void>, // there's more to show. With the items whose sales failed to load.
        onloaded: () => Promise<void>, // also after it was stopped or failed
        getError?: (e: unknown) => string|null, // its own message for some errors
        isLoading?: boolean
    }

    let { step, what = step ?? "", requests, delay, note = "", leftOut = "", load, source, getTasks, keepSack = false, onchange, onloaded, getError, isLoading = $bindable(false) }: Props = $props();

    let progress: string|null = $state(null);
    let error: string|null = $state(null);
    let limitedUntil: number|null = $state(null); // saved, so it's still known after a reload
    let abort: AbortController|null = $state.raw(null);

    const duration = $derived.by(() => {
        const minutes = Math.round(requests * delay / 60_000);
        return minutes < 2 ? "" : `, about ${minutes} minutes`;
    });

    const ShowEvery = 5000; // the whole list is worked out again each time

    let node: HTMLElement;
    let followed: string|null = null; // the job this page saw running
    let shownAt = 0;
    let isBehind = false;
    let timer: ReturnType<typeof setTimeout>|undefined;
    const job = $derived(source ? getJob(source) : null);

    $effect(() => {
        const current = job;
        untrack(() => follow(current));
    });

    function follow(current: LoadJob|null): void {
        if (current && !current.end) {
            followed = current.id;
            isLoading = true;
            progress = isFirst(loads.row, current) ? getProgress(current) : "Starts after the other load.";
            isBehind = true;
            showLater();
        } else if (followed) {
            const isSame = current?.id === followed;
            followed = null;
            finish(isSame ? current : null).catch(e => console.error(e));
        } else if (current?.end && !current.end.isSeen) { // while another page was open
            showEnd(current);
        }
    }

    function showLater(): void {
        if (!timer && isBehind && document.visibilityState === "visible") {
            timer = setTimeout(async () => {
                isBehind = false;
                shownAt = Date.now();
                await onchange?.(job?.skipped ?? []).catch(e => console.error(e));
                timer = undefined;
                if (followed) {
                    showLater();
                }
            }, Math.max(0, shownAt + ShowEvery - Date.now()));
        }
    }

    function showEnd({id, end}: LoadJob): void {
        if (end?.reason === "failed") {
            error = getFailure(new Error(end.cause ?? ""));
        }
        closeEnd(id).catch(e => console.error(e));
    }

    async function finish(ended: LoadJob|null): Promise<void> {
        clearTimeout(timer);
        timer = undefined;
        progress = null;
        if (ended) {
            showEnd(ended);
        }
        await refresh();
        await onchange?.(ended?.skipped ?? []);
        await onloaded();
        isLoading = followed !== null; // another tab can have started the next one
    }

    async function startJob(): Promise<void> {
        isLoading = true;
        error = null;
        try {
            await startLoadJob({source: source!, what: step!, keepSack}, getTasks!());
        } catch (e) {
            console.error(e);
            error = getReloadMessage() ?? getFailure(e);
        }
        isLoading = followed !== null || (job !== null && !job.end);
    }

    function getFailure(e: unknown): string {
        return getError?.(e) ?? `Couldn't load ${requests === 1 ? "the" : "all"} ${job?.what ?? step}. Wait a minute, then try again.`;
    }

    async function start(): Promise<void> {
        const controller = new AbortController();
        const loading = step;
        abort = controller;
        isLoading = true;
        error = null;
        try {
            await load!(controller.signal, text => {
                if (!controller.signal.aborted) {
                    progress = text;
                }
            });
        } catch (e) {
            error = getReloadMessage();
            if (!error && !controller.signal.aborted && !(e instanceof RateLimitError)) { // that has its own message
                console.error(e);
                error = getError?.(e) ?? `Couldn't load ${requests === 1 ? "the" : "all"} ${loading}. Wait a minute, then try again.`;
            }
        }
        await refresh();
        await onloaded();
        progress = null;
        abort = null;
        isLoading = false;
    }

    function onclick(): void {
        if (abort) {
            abort.abort();
            progress = "Stopping";
        } else if (isLoading) {
            if (job && !job.end) {
                progress = "Stopping";
                stopLoadJob(job.id).catch(e => error = getReloadMessage() ?? String(e));
            }
        } else if (source && step) {
            startJob();
        } else if (step) {
            start();
        }
    }

    async function refresh(): Promise<void> {
        try {
            limitedUntil = await SteamQueue.getLimitedUntil();
        } catch (e) {
            console.error(e);
        }
    }

    onDestroy(() => {
        abort?.abort(); // closing a window that has this stops it, unless it goes on on other pages
        clearTimeout(timer);
    });

    onMount(() => {
        refresh();
        document.addEventListener("visibilitychange", refresh);
        document.addEventListener("visibilitychange", showLater);
        const unregister = source && registerControl(source, node);
        const interval = setInterval(refresh, 60 * 1000);
        return () => {
            clearInterval(interval);
            unregister?.();
            document.removeEventListener("visibilitychange", showLater);
            document.removeEventListener("visibilitychange", refresh);
        };
    });
</script>


<div class="bar" bind:this={node}>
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
        {#if progress}
            {progress}
        {:else}
            {note}
        {/if}
    </span>
</div>

<!-- It's about the step on the button, and that one says Stop during a load -->
{#if leftOut && step && !isLoading}
    <p class="left-out">{leftOut}</p>
{/if}

{#if limitedUntil !== null}
    <div class="error" role="alert">{new RateLimitError(limitedUntil).message}</div>
{:else if error}
    <div class="error" role="alert">{error}</div>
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
