<script lang="ts">
    import browser from "webextension-polyfill";
    import SteamQueue, {RateLimitError} from "@Content/Modules/Market/SteamQueue";
    import {onMount} from "svelte";

    interface Props {
        step: string|null, // what's loaded next, null when there's nothing left
        requests: number,
        delay: number, // between requests, in milliseconds
        note?: string,
        load: (signal: AbortSignal, report: (text: string) => void) => Promise<void>,
        onloaded: () => Promise<void>, // also after it was stopped or failed
        isLoading?: boolean
    }

    let { step, requests, delay, note = "", load, onloaded, isLoading = $bindable(false) }: Props = $props();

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
            if (!browser.runtime?.id) { // this page can't reach the extension anymore
                error = "The extension was reloaded or updated. Reload this page to go on.";
            } else if (!controller.signal.aborted && !(e instanceof RateLimitError)) { // that has its own message
                console.error(e);
                error = `Couldn't load ${requests === 1 ? "the" : "all"} ${loading}. Wait a minute, then try again.`;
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
                Load {step} ({requests.toLocaleString("en-US")} {requests === 1 ? "request" : "requests"}{duration})
            {:else}
                All loaded
            {/if}
        </span>
    </button>
    <span role="status">
        {#if progress}
            {progress}.{abort?.signal.aborted ? "" : " Keep this page open, a reload stops it."}
        {:else}
            {note}
        {/if}
    </span>
</div>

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

    .error {
        margin-bottom: 12px;
        padding: 10px;
        border-left: 3px solid #ff7b7b;
        background: #1b1d22;
        color: #ffb3b3;
    }
</style>
