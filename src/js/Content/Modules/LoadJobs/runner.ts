import {
    connect, disconnect, endAll, getEnd, getOwner, mutate, readRow, refresh, removeJobsOfOthers, reportBroken, setOwner, takeOver, watchJobs
} from "@Content/Modules/LoadJobs/LoadJobs.svelte";
import runTask from "@Content/Modules/LoadJobs/tasks";
import {getDelay, type LoadJob, type LoadTask} from "@Content/Modules/LoadJobs/types";
import {recordAllCosts} from "@Content/Features/Community/Badges/allCosts";
import {recordPackResults} from "@Content/Features/Community/BoosterCreator/packResults";
import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
import GemItems from "@Content/Modules/Market/GemItems";
import {getBookKey} from "@Content/Modules/Market/bookItem";
import SteamQueue, {NotYetError, RateLimitError, StoppedError} from "@Content/Modules/Market/SteamQueue";
import LocalStorage from "@Core/Storage/LocalStorage";

const LockName = "as_load_job"; // held by the one page that runs the loads
const LeftKey = "as_load_left"; // in sessionStorage, the job whose request was cut off when this tab went to another page
const RenewAfter = 30 * 1000;
const StuckAfter = 150 * 1000; // timers in a hidden tab run once a minute
const MaxFailures = 3; // in a row
const MaxLost = 3;
const RetryWaits = [5, 10, 20, 30, 30, 30, 30, 30, 30, 30]; // seconds, about 4 minutes together
const RecordEvery = 50; // bids, another page can replace the gem price they belong to

export const SignedOut = "0"; // the market can be checked without an account

type Verdict = "run"|"wait"|"other-account"|"other-currency";

let isStarted = false;
let isLeaving = false;
let timesLeft = 0; // the back button brings a page back with everything it was doing
let isRunning = false;
let waiting: AbortController|null = null; // for the lock
let sending: string|null = null; // the job with a request on its way

const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

/** Whether this page can go on with a job, which another one may have started */
async function getVerdict(job: LoadJob): Promise<Verdict> {
    const owner = getOwner();
    const cachedUser = await LocalStorage.get("cachedUser"); // the account of the newest page
    if (job.steamId !== owner) {
        return cachedUser === owner && owner !== SignedOut ? "other-account" : "wait"; // or this tab is from before the account was changed
    }
    if (cachedUser && cachedUser !== SignedOut && cachedUser !== owner) {
        return "wait";
    }
    const wallet = await LocalStorage.get("wallet_currency");
    if (wallet && wallet !== job.currency) {
        return "other-currency";
    }
    return CurrencyManager.storeCurrency === job.currency ? "run" : "wait";
}

/** The first job this page can run. Cleans up the ones that nobody should. */
async function getNext(holder: string|null): Promise<{job: LoadJob, at: number}|null> {
    for (;;) {
        const row = await readRow();
        const jobs = row.jobs.filter(({end}) => !end);
        const job = jobs.find(({steamId}) => steamId === getOwner()) ?? jobs[0]; // one of another account doesn't hold it up
        if (!job || isLeaving || (holder && row.holder !== holder)) {
            return null;
        }
        switch (await getVerdict(job)) {
            case "run": return {job, at: row.at};
            case "wait": return null;
            case "other-account":
                await removeJobsOfOthers(getOwner()!);
                break;
            case "other-currency":
                await endAll("failed", `Prices aren't in ${job.currency}`);
        }
    }
}

/** Its answer never came, so it's sent again */
function takeBack(job: LoadJob): void {
    job.isSending = false;
    job.sentInTask--;
    if (job.sentInTask > 0) {
        job.extra--;
        job.more++;
    }
}

/** What fetch throws when the request never reached Steam */
function isOffline(e: unknown): boolean {
    return e instanceof TypeError && e.message === "Failed to fetch";
}

/** Ends early when the job does, or the next one would have to wait as well */
async function waitForConnection(id: string, holder: string, ms: number): Promise<void> {
    const end = Date.now() + ms;
    while (Date.now() < end && !isLeaving) {
        await sleep(Math.min(1000, end - Date.now()));
        const row = await readRow();
        if (row.holder !== holder || !row.jobs.some(job => job.id === id && !job.end)) {
            return;
        }
    }
}

/** The page before this one was closed or left during a request, so the answer is lost and it's sent again */
async function repeatLost(job: LoadJob, holder: string): Promise<void> {
    const isOwnTab = sessionStorage.getItem(LeftKey) === job.id;
    sessionStorage.removeItem(LeftKey);
    await mutate(job.id, holder, job => {
        takeBack(job);
        job.lost += isOwnTab ? 0 : 1; // going to another page is fine any number of times
        if (job.lost >= MaxLost) {
            job.end = getEnd("failed", "The answers never came");
        }
    });
}

async function runAll(): Promise<void> {
    const holder = crypto.randomUUID();
    if (!await takeOver(holder)) {
        return;
    }
    let tasks: {id: string, list: LoadTask[]} = {id: "", list: []}; // of the current job

    for (;;) {
        const next = await getNext(holder);
        if (!next) {
            return;
        }
        const {job, at} = next;
        if (job.isSending) {
            await repeatLost(job, holder);
            continue;
        }
        if (tasks.id !== job.id) {
            tasks = {id: job.id, list: (await LocalStorage.get("load_tasks"))?.[job.id] ?? []};
        }
        const task = tasks.list[job.next];
        if (!task) {
            await mutate(job.id, holder, job => {
                job.end = getEnd("failed", "The rest of the load is gone");
            });
            continue;
        }

        let wait = 0;
        try {
            wait = await SteamQueue.getWait(getDelay(task));
            if (wait === 0) {
                await runOne(job, task, tasks.list, holder);
                continue;
            }
        } catch (e) {
            if (e instanceof RateLimitError) {
                await endAll("limited", e.message);
                return;
            }
            if (!(e instanceof NotYetError)) {
                throw e;
            }
            wait = 250;
        }
        if (Date.now() - at > RenewAfter) {
            await mutate(job.id, holder, () => {});
        }
        await sleep(Math.min(wait, RenewAfter));
    }
}

/** About a single item. A failed one is left out, or it would stop the others every time. Several in a row mean that something else is wrong. */
function isAboutOne(task: LoadTask): task is LoadTask & {type: "sales"|"gems"} {
    return task.type === "sales" || task.type === "gems";
}

function getSkippable(task: LoadTask, e: unknown): string|null {
    return isAboutOne(task) && !isOffline(e) && (task.type === "sales" || GemItems.canSkip(e)) ? task.hash : null;
}

const countGames = (tasks: LoadTask[]) => tasks.reduce((sum, task) => sum + (task.type === "cheapest" ? task.games.length : 0), 0);

async function runOne(job: LoadJob, task: LoadTask, tasks: LoadTask[], holder: string): Promise<void> {
    const canSend = async () => {
        if (isLeaving || await getVerdict(job) !== "run") {
            return false;
        }
        sending = job.id; // before it's marked, the page can be left in between
        const isMarked = await mutate(job.id, holder, job => {
            job.isSending = true;
            job.sentInTask++;
            if (job.sentInTask > 1) {
                job.extra++;
                job.more = Math.max(0, job.more - 1);
            }
        }) !== null;
        if (!isMarked) {
            sending = null;
        }
        return isMarked;
    };

    const before = timesLeft;
    let failure: unknown = null;
    let result: Awaited<ReturnType<typeof runTask>> = {isDone: true};
    try {
        result = await runTask(task, job, {delay: getDelay(task), canSend});
    } catch (e) {
        if (e instanceof StoppedError) {
            return;
        }
        if (e instanceof NotYetError || e instanceof RateLimitError) {
            throw e;
        }
        await sleep(1000); // leaving the page cuts off its requests just before it says so
        if (isLeaving || before !== timesLeft) {
            return; // still marked, the next page sends it again
        }
        // Only a load that had a connection before waits for it to come back
        const retries = job.retries ?? 0;
        if (isOffline(e) && (job.next > 0 || job.sentInTask > 0) && retries < RetryWaits.length) {
            const isGoingOn = await mutate(job.id, holder, job => {
                takeBack(job);
                job.retries = retries + 1;
            }) !== null;
            if (isGoingOn) {
                await waitForConnection(job.id, holder, RetryWaits[retries]! * 1000);
            }
            return;
        }
        console.error(e);
        failure = e;
    } finally {
        if (!isLeaving) {
            sending = null;
        }
    }

    if (task.type === "gems" && !failure && job.failed.length > 0) {
        await GemItems.saveUnknown(job.failed).catch(e => console.error(e));
    }
    const skippable = failure ? getSkippable(task, failure) : null;
    const done = job.next + 1;
    if (job.keepSack && result.isDone && !failure && (done === job.count || done % RecordEvery === 0)) {
        await recordPackResults(job.steamId).catch(e => console.error(e));
    }
    if (job.allCosts && result.isDone && !failure && done === job.count) {
        const appids = tasks.flatMap(task => task.type === "cards" ? task.games.map(({appid}) => appid) : []);
        await recordAllCosts(job.steamId, job.allCosts, appids).catch(e => console.error(e));
    }
    await mutate(job.id, holder, job => {
        job.isSending = false;
        job.lost = 0;
        job.retries = 0;
        const cause = failure instanceof Error ? failure.message : String(failure);
        if (failure && skippable === null) {
            job.end = getEnd("failed", cause);
            return;
        }
        if (skippable !== null) {
            job.failed = [...job.failed, skippable];
            if (job.failed.length === MaxFailures) {
                job.end = getEnd("failed", cause);
                return;
            }
        } else if (isAboutOne(task) && job.failed.length > 0) {
            job.skipped = [...job.skipped, ...job.failed];
            job.failed = [];
        }
        job.misses = result.misses ?? job.misses;
        if (result.isUseless && task.type === "bid") {
            job.useless = [...job.useless, getBookKey({appid: task.appid, marketHash: task.hash})];
        }
        job.pages = result.isDone ? null : result.pages ?? null;
        job.more = result.isDone ? 0 : result.more ?? 1;
        job.hash = result.isDone ? undefined : result.hash;
        job.start = result.isDone ? 0 : result.start ?? 0;
        if (job.games) {
            job.games.left = countGames(tasks.slice(done)) + (result.isDone ? 0 : result.left ?? countGames([task]));
        }
        if (!result.isDone) {
            return;
        }
        job.next++;
        job.sentInTask = 0;
        if (job.next >= job.count) {
            job.end = job.failed.length > 0 ? getEnd("failed", cause) : getEnd("done");
            job.skipped = [...job.skipped, ...job.failed];
            job.end.isSeen ||= result.isPartial ?? false;
        }
    });
}

async function tryRun(): Promise<void> {
    while (!waiting && !isRunning && !isLeaving) {
        const next = await getNext(null);
        if (!next || waiting || isRunning) {
            return;
        }
        const controller = new AbortController();
        waiting = controller;
        try {
            await navigator.locks.request(LockName, {signal: controller.signal}, hold);
        } catch (e) {
            if (!controller.signal.aborted) {
                throw e;
            }
            return;
        } finally {
            if (waiting === controller) {
                waiting = null;
            }
        }
    }
}

async function hold(): Promise<void> {
    waiting = null;
    isRunning = true;
    try {
        await runAll();
    } finally {
        isRunning = false;
    }
}

/** A page that hangs keeps its lock. It sends nothing after this, its jobs have another holder. */
async function replaceStuck(): Promise<void> {
    if (isRunning || document.visibilityState !== "visible") {
        return;
    }
    const next = await getNext(null);
    if (next && !isRunning && Date.now() - next.at > StuckAfter) {
        waiting?.abort();
        await navigator.locks.request(LockName, {steal: true}, hold);
    }
}

function look(): void {
    tryRun().catch(reportBroken);
}

/** Once on every page. Goes on with what another page started, and tells the lists on this one. */
export function startLoadJobs(steamId: string): void {
    setOwner(steamId);
    if (isStarted) {
        return;
    }
    isStarted = true;
    watchJobs(look);
    window.addEventListener("pagehide", () => {
        isLeaving = true;
        timesLeft++;
        if (sending) {
            sessionStorage.setItem(LeftKey, sending);
        }
        waiting?.abort();
        disconnect();
    });
    window.addEventListener("pageshow", ({persisted}) => {
        if (persisted) { // with the back button
            isLeaving = false;
            sending = null;
            connect();
        }
    });
    document.addEventListener("visibilitychange", look);
    setInterval(() => {
        refresh()
            .then(replaceStuck)
            .then(look)
            .catch(reportBroken);
    }, 30 * 1000);
    connect();
}
