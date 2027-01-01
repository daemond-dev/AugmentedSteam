<script lang="ts">
    import {closeEnd, isShownByControl, loads, stopLoadJob} from "@Content/Modules/LoadJobs/LoadJobs.svelte";
    import {getEndText, getLinkText, getPauseText, getProgress} from "@Content/Modules/LoadJobs/texts";
    import type {LoadJob} from "@Content/Modules/LoadJobs/types";
    import {getReloadMessage} from "@Content/Modules/Market/loadError";
    import SteamQueue, {RateLimitError} from "@Content/Modules/Market/SteamQueue";
    import {onMount} from "svelte";

    interface Props {
        isWide?: boolean, // Steam's newer pages are
        onshow?: () => void // there's something to say
    }

    let { isWide = false, onshow }: Props = $props();

    const PausedAfter = 60 * 1000;

    let now: number = $state(Date.now());
    let limitedUntil: number|null = $state(null);
    let isHidden: boolean = $state(true); // the button for it is on the screen
    let lookedFor: string|null = $state(null); // the job that was looked up for, a new one can have its button on the screen
    let isVisible: boolean = $state(document.visibilityState === "visible");
    let stopping: string|null = $state(null);
    let ended = $state.raw<LoadJob|null>(null); // stays until it's closed or the next page
    let wasShown: boolean = $state(false); // the page doesn't move under a finger when it's gone
    let needsReload: boolean = $state(false);

    const running = $derived(loads.row?.jobs.find(({end}) => !end) ?? null);
    const isPaused = $derived(loads.row !== null && now - loads.row.at > PausedAfter);
    // One that took a single request isn't worth a message, unless it failed
    const unseen = $derived(loads.row?.jobs.filter(({end, count, extra}) => end && !end.isSeen && (end.reason !== "done" || count + extra > 1)) ?? []);
    const current = $derived(running ?? ended);
    const shown = $derived(isHidden || current?.id !== lookedFor ? null : current);
    const text = $derived.by(() => {
        if (needsReload && wasShown) {
            return getReloadMessage();
        }
        if (!shown) {
            return null;
        }
        if (!shown.end) {
            return stopping === shown.id ? "Stopping" : isPaused ? getPauseText(shown) : getProgress(shown);
        }
        return shown.end.reason !== "limited" ? getEndText(shown) : limitedUntil !== null ? new RateLimitError(limitedUntil).message : null;
    });

    $effect(() => {
        if (text) {
            wasShown = true;
            onshow?.();
        }
    });

    $effect(() => {
        if (!running && !ended && isVisible && !isHidden && unseen.length > 0) {
            ended = unseen.find(({end}) => end!.reason !== "done") ?? unseen[0]!;
            closeEnd(ended.id).catch(e => console.error(e));
        }
    });

    async function look(): Promise<void> {
        now = Date.now();
        isVisible = document.visibilityState === "visible";
        needsReload = getReloadMessage() !== null;
        if (!needsReload && loads.row?.jobs.length) {
            const {id, source} = current ?? unseen[0] ?? loads.row.jobs[0]!;
            isHidden = isShownByControl(source);
            lookedFor = id;
            limitedUntil = await SteamQueue.getLimitedUntil();
        }
    }

    async function stop({id}: LoadJob): Promise<void> {
        stopping = id;
        await stopLoadJob(id).catch(e => console.error(e));
        stopping = null;
    }

    onMount(() => {
        const update = () => look().catch(e => console.error(e));
        update();
        const timer = setInterval(update, 500); // a tab of this page can show or hide the button
        return () => clearInterval(timer);
    });
</script>


{#if text || wasShown}
    <div class="load-job" class:is-wide={isWide}>
        {#if text}
            <!-- The progress changes every two seconds, only the end is worth reading out -->
            <span class="text" role={shown?.end ? "status" : undefined}>{text}</span>
            {#if shown && !shown.end && stopping !== shown.id}
                <button type="button" onclick={() => stop(shown)}>Stop</button>
            {:else if shown?.end}
                {#if shown.end.reason !== "limited" && shown.page !== window.location.href}
                    <a href={shown.page}>{getLinkText(shown.page)}</a>
                {/if}
                <button type="button" onclick={() => ended = null}>Close</button>
            {/if}
        {/if}
    </div>
{/if}


<style>
    .load-job {
        box-sizing: border-box;
        display: flex;
        align-items: center;
        gap: 12px;
        height: 36px;
        max-width: 940px;
        margin: 0 auto;
        padding: 0 12px;
        color: #c6d4df;
        font-size: 13px;
        line-height: 20px;
        text-align: left;
    }

    .text {
        flex: 0 1 auto;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    a,
    button {
        flex: none;
    }

    a {
        color: #66c0f4;
    }

    /* Steam's newer pages don't have the button styles of the older ones */
    button {
        height: 24px;
        padding: 0 12px;
        border: 0;
        border-radius: 2px;
        background: #3d4450;
        color: #dcdedf;
        font: inherit;
        cursor: pointer;
    }

    button:hover {
        background: #48505e;
    }

    .is-wide {
        max-width: 1200px;
        padding: 0;
    }

    @media (max-width: 910px) {
        .load-job {
            height: 48px;
            padding: 0 16px;
        }

        button {
            height: 40px;
        }
    }
</style>
