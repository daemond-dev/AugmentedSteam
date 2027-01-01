<script lang="ts">
    import {getReloadMessage} from "@Content/Modules/Market/loadError";
    import SteamQueue, {RateLimitError} from "@Content/Modules/Market/SteamQueue";
    import {onDestroy, onMount} from "svelte";

    interface Props {
        step: string|null, // what's loaded next, null when there's nothing left
        what?: string, // the same with how many there are, for the button
        requests: number,
        delay: number, // between requests, in milliseconds
        note?: string,
        leftOut?: string, // about the packs the button doesn't load yet
        load: (signal: AbortSignal, report: (text: string) => void) => Promise<void>,
        onloaded: () => Promise<void>, // also after it was stopped or failed
        getError?: (e: unknown) => string|null, // its own message for some errors
        isLoading?: boolean
    }

    let { step, what = step ?? "", requests, delay, note = "", leftOut = "", load, onloaded, getError, isLoading = $bindable(false) }: Props = $props();

    let progress: string|null = $state(null);
    let error: string|null = $state(null);
    let limitedUntil: number|null = $state(null); // saved, so it's still known after a reload
    let abort: AbortController|null = $state.raw(null);

    const duration = $derived.by(() => {
        const minutes = Math.round(requests * delay / 60_000);
        return minutes < 2 ? "" : `, about ${minutes} minutes`;
    });

    async function start(): Promise<void> {
        const controller = new AbortController();
        const loading = step;
        abort = controller;
        isLoading = true;
        error = null;
        try {
            await load(controller.signal, text => {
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

    onDestroy(() => abort?.abort()); // closing a window that has this stops it

    onMount(() => {
        refresh();
        document.addEventListener("visibilitychange", refresh);
        const timer = setInterval(refresh, 60 * 1000);
        return () => {
            clearInterval(timer);
            document.removeEventListener("visibilitychange", refresh);
        };
    });
</script>


<div class="bar">
    <!-- One button for all steps, the keyboard focus would be lost if it was replaced -->
    <button type="button" class="btn_medium {abort ? "btn_grey_grey" : "btn_darkblue_white_innerfade"}"
            class:btn_disabled={!abort && !step} aria-disabled={!abort && !step} {onclick}>
        <span>
            {#if abort}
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
            {progress}.{abort?.signal.aborted ? "" : " Keep this page open."}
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
