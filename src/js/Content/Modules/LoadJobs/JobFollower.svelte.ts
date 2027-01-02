import {closeEnd, getJob, loads, registerControl, startLoadJob, stopLoadJob} from "@Content/Modules/LoadJobs/LoadJobs.svelte";
import {addReason, getProgress, isFirst} from "@Content/Modules/LoadJobs/texts";
import type {LoadJob, LoadSource, LoadTask, NewLoadJob} from "@Content/Modules/LoadJobs/types";
import {getReloadMessage} from "@Content/Modules/Market/loadError";
import OtherAccountError from "@Content/Modules/Market/OtherAccountError";
import SteamQueue, {RateLimitError} from "@Content/Modules/Market/SteamQueue";
import {onDestroy, onMount, tick, untrack} from "svelte";

// A whole list is worked out again each time. One that takes long gets its answers a few at a time.
const MaxWait = 5000;
const WaitFactor = 20;

interface Options {
    sources: LoadSource[], // one of them at a time
    onchange: (job: LoadJob|null) => Promise<void>, // there's more to show, also at the end
    onend?: () => Promise<void>|void, // after that, also when it was stopped or failed
    getFailure: (e: unknown, job: LoadJob|null) => string
}

/** What a list shows of its load, whichever page runs it. Make one while the component starts. */
export default class JobFollower {

    isLoading: boolean = $state(false);
    progress: string|null = $state(null);
    error: string|null = $state(null);
    limit: string|null = $state(null); // when Steam takes requests again
    useless: ReadonlySet<string> = $state.raw(new Set()); // see LoadJob

    readonly #options: Options;
    readonly #jobs: LoadJob[];
    #followed: string|null = null; // the job this page saw running
    #abort: AbortController|null = null; // before the job starts
    #showAt = 0; // not before
    #seen = ""; // what the page knows of the job
    #isBehind = false;
    #timer: ReturnType<typeof setTimeout>|undefined;

    constructor(options: Options) {
        this.#options = options;
        this.#jobs = $derived(options.sources.map(getJob).filter(job => job !== null));

        $effect(() => {
            const jobs = this.#jobs;
            untrack(() => this.#follow(jobs));
        });
        $effect(() => {
            if (loads.isBroken && this.isLoading) {
                clearTimeout(this.#timer);
                this.error = getReloadMessage();
                this.progress = null;
                this.isLoading = false;
            }
        });
        onMount(() => {
            const show = () => this.#showLater();
            document.addEventListener("visibilitychange", show);
            return () => document.removeEventListener("visibilitychange", show);
        });
        onDestroy(() => {
            this.#abort?.abort();
            clearTimeout(this.#timer);
        });
    }

    get #active(): LoadJob|null {
        return this.#jobs.find(({end}) => !end) ?? null;
    }

    /** For the element that shows the progress, the bar at the top isn't needed while that's on the screen */
    readonly control = (node: Element): () => void => {
        const removers = this.#options.sources.map(source => registerControl(source, node));
        return () => removers.forEach(remove => remove());
    };

    /** @param prepare Runs before the tasks are asked for. False when it can't go on. */
    async start(job: NewLoadJob, getTasks: () => LoadTask[], prepare?: (signal: AbortSignal) => Promise<boolean>): Promise<void> {
        if (this.isLoading) {
            return;
        }
        const controller = new AbortController();
        const {signal} = controller;
        this.#abort = controller;
        this.isLoading = true;
        this.error = null;
        this.limit = null;
        try {
            if (!prepare || await prepare(signal)) {
                signal.throwIfAborted();
                if (prepare) {
                    await tick(); // it can change what there is to load
                }
                const tasks = getTasks();
                if (tasks.length > 0) {
                    this.progress = getProgress({verb: "load", next: 0, extra: 0, more: 0, count: tasks.length, ...job});
                }
                await startLoadJob(job, tasks);
                if (signal.aborted && this.#active) {
                    await stopLoadJob(this.#active.id);
                }
            }
        } catch (e) {
            if (e instanceof RateLimitError) {
                this.limit = e.message;
            } else if (!signal.aborted) {
                console.error(e);
                this.error = getReloadMessage() ?? (e instanceof OtherAccountError ? e.message : this.#options.getFailure(e, null));
            }
        }
        this.#abort = null;
        if (!this.#followed && !this.#active) {
            await this.#end(null);
        }
    }

    stop(): void {
        const job = this.#active;
        if (this.#abort) {
            this.#abort.abort();
        } else if (job) {
            stopLoadJob(job.id).catch(e => this.error = getReloadMessage() ?? String(e));
        } else {
            return;
        }
        this.progress = "Stopping";
    }

    #follow(jobs: LoadJob[]): void {
        const found = jobs.flatMap(({useless}) => useless).filter(key => !this.useless.has(key));
        if (found.length > 0) {
            this.useless = new Set([...this.useless, ...found]);
        }

        const current = this.#active;
        if (current) {
            if (current.id !== this.#followed) { // can be from another tab
                this.error = null;
                this.limit = null;
            }
            this.#followed = current.id;
            this.isLoading = true;
            this.progress = isFirst(loads.row, current) ? getProgress(current) : "Starts after the other load.";
            const seen = `${current.id} ${current.next} ${current.extra}`;
            if (seen !== this.#seen) {
                this.#seen = seen;
                this.#isBehind = true;
                this.#showLater();
            }
        } else if (this.#followed) {
            const ended = jobs.find(({id}) => id === this.#followed) ?? null;
            this.#followed = null;
            this.#end(ended).catch(e => console.error(e));
        } else {
            jobs.filter(({end}) => !end!.isSeen).forEach(job => this.#showEnd(job)); // while another page was open
        }
    }

    #showLater(): void {
        if (this.#timer || !this.#isBehind || document.visibilityState !== "visible") {
            return;
        }
        this.#timer = setTimeout(async () => {
            this.#isBehind = false;
            const startedAt = Date.now();
            await this.#options.onchange(this.#active).catch(e => console.error(e));
            this.#showAt = Date.now() + Math.min(MaxWait, (Date.now() - startedAt) * WaitFactor);
            this.#timer = undefined;
            if (this.#followed) {
                this.#showLater();
            }
        }, Math.max(0, this.#showAt - Date.now()));
    }

    #showEnd(job: LoadJob): void {
        const {id, end} = job;
        if (end?.reason === "failed") {
            this.error = addReason(this.#options.getFailure(new Error(end.cause ?? ""), job), end.cause);
        } else if (end?.reason === "limited") {
            SteamQueue.getLimitedUntil()
                .then(until => this.limit = until === null ? null : new RateLimitError(until).message)
                .catch(e => console.error(e));
        }
        closeEnd(id).catch(e => console.error(e));
    }

    async #end(ended: LoadJob|null): Promise<void> {
        clearTimeout(this.#timer);
        this.#timer = undefined;
        this.#isBehind = false;
        if (ended) {
            this.#showEnd(ended);
        }
        try {
            await this.#options.onchange(ended);
            await this.#options.onend?.();
        } finally {
            this.isLoading = this.#followed !== null; // another tab can have started the next one
            if (!this.isLoading) {
                this.progress = null;
            }
        }
    }
}
