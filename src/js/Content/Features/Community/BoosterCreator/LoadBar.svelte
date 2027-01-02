<script lang="ts" module>
    import type {LoadTask} from "@Content/Modules/LoadJobs/types";

    /** What can be loaded when nothing has to be: numbers over an hour old that are still good enough, and the ones that failed */
    export interface Update {
        target: string, // on the button, like "24 packs in this list". Empty when only failed ones are left.
        what: string, // in the progress, like "newer prices and sales"
        oldest: number|null, // when that one was loaded
        failed?: string, // like "the sales of 2 cards"
        tasks: LoadTask[],
        keepSack?: boolean,
        games?: number
    }
</script>

<script lang="ts">
    import JobFollower from "@Content/Modules/LoadJobs/JobFollower.svelte";
    import {getDelay, type LoadJob, type LoadSource} from "@Content/Modules/LoadJobs/types";
    import {formatAge} from "@Content/Modules/Market/age";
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
        update?: Update|null, // what can be loaded again when nothing is left
        onchange?: (skipped: string[]) => Promise<void>, // there's more to show. With the items whose sales failed to load.
        onloaded: () => Promise<void>, // also after it was stopped or failed
        getGame?: (appid: number) => string|undefined, // its name, for an error about one card
        getError?: (e: unknown) => string|null, // its own message for some errors
        isLoading?: boolean
    }

    let { step, what = step ?? "", requests, delay, note = "", leftOut = "", source, getTasks, games, prepare, keepSack = false, update = null, onchange, onloaded, getGame, getError, isLoading = $bindable(false) }: Props = $props();

    let hasLoaded: boolean = $state(false); // since the page was opened
    let rest: HTMLElement|undefined = $state();
    let hadFocus = false;
    let limitedUntil: number|null = $state(null); // saved, so it's still known after a reload

    function getCount(requests: number, time: number): string {
        const minutes = Math.round(time / 60_000);
        return `(${requests.toLocaleString("en-US")} ${requests === 1 ? "request" : "requests"}${minutes < 2 ? "" : `, about ${minutes} minutes`})`;
    }

    const canUpdate = $derived(!step && update !== null && update.tasks.length > 0);

    /** At the end of a load that got everything else */
    function getSkippedError(job: LoadJob|null): string|null {
        if (!job || job.next < job.count || job.skipped.length === 0) {
            return null;
        }
        const [hash = ""] = job.skipped;
        const name = hash.replace(/^\d+-/, "");
        const game = getGame?.(parseInt(hash));
        const items = job.skipped.length > 1 ? `${job.skipped.length} items` : game && !name.includes(game) ? `${name} from ${game}` : name;
        return `Couldn't load the ${source === "gemItems" ? "gem value" : "sales"} of ${items}. Wait a minute, then try again.`;
    }

    const restText = $derived.by(() => {
        const {failed, oldest} = canUpdate ? update! : {};
        const age = oldest ? `Oldest numbers from ${formatAge(oldest, Date.now())}.` : "";
        return failed ? `All loaded except ${failed}. ${age}`.trim() : age || `All loaded${hasLoaded ? " just now" : ""}.`;
    });

    const follower = new JobFollower({
        sources: untrack(() => [source]),
        onchange: async job => onchange?.(job?.skipped ?? []),
        onend: async() => {
            hasLoaded = true;
            await refresh();
            await onloaded();
        },
        getFailure: (e, job) => getError?.(e) ?? getSkippedError(job) ?? `Couldn't load ${requests === 1 ? "the" : "all"} ${job?.what ?? step}. Wait a minute, then try again.`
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
        } else if (canUpdate) {
            const {what, tasks, keepSack, games} = update!;
            follower.start({source, what, keepSack, ...games ? {games: {left: games, total: games}} : {}}, () => tasks, prepare);
        }
    }

    // The button is gone when nothing is left, the keyboard goes on from the text in its place
    $effect.pre(() => {
        if (!isLoading && !step && !canUpdate) {
            hadFocus = Boolean(document.activeElement?.closest(".as-load-button"));
        }
    });
    $effect(() => {
        if (rest && hadFocus) {
            hadFocus = false;
            rest.focus({preventScroll: true});
        }
    });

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
    {#if !isLoading && !step}
        <span class="rest" tabindex="-1" bind:this={rest}>{restText}</span>
    {/if}
    <!-- One button for all steps, the keyboard focus would be lost if it was replaced -->
    {#if isLoading || step || canUpdate}
        <button type="button" class="as-load-button btn_medium {isLoading || !step ? "btn_grey_grey" : "btn_darkblue_white_innerfade"}" {onclick}>
            <span>
                {#if isLoading}
                    Stop
                {:else if step}
                    Load {what} {getCount(requests, requests * delay)}
                {:else}
                    {update!.target ? `Update ${update!.target}` : "Try again"} {getCount(update!.tasks.length, update!.tasks.reduce((sum, task) => sum + getDelay(task), 0))}
                {/if}
            </span>
        </button>
    {/if}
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

    .rest {
        color: #acb2b8;
        outline: 0;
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
