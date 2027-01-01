import type {LoadEnd, LoadJob, LoadRow, LoadSource, LoadTask, NewLoadJob} from "@Content/Modules/LoadJobs/types";
import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
import {getReloadMessage} from "@Content/Modules/Market/loadError";
import {requireSameAccount} from "@Content/Modules/Market/OtherAccountError";
import LocalStorage from "@Core/Storage/LocalStorage";

const LockName = "as_load_jobs";
const ChannelName = "as_load_jobs";

/** A load that stood still for longer doesn't go on by itself. Long enough for a visit to the store, nothing starts again hours later. */
export const MaxPause = 10 * 60 * 1000;

/** What's saved for the account of this page, without anything that's too old. Read it in a component to follow a load. */
export const loads: {row: LoadRow|null, isBroken: boolean} = $state({row: null, isBroken: false}); // broken until the page is reloaded

const listeners: Set<() => void> = new Set();
let channel: BroadcastChannel|null = null;
let owner: string|null = null; // the account this page is for

export function setOwner(steamId: string): void {
    owner = steamId;
}

export function getOwner(): string|null {
    return owner;
}

/** A clock that was changed counts as too old as well */
function isExpired(at: number, now: number): boolean {
    return Math.abs(now - at) > MaxPause;
}

function clean(row: LoadRow|undefined, now: number): LoadRow {
    const jobs = (row?.jobs ?? []).filter(({end}) => !isExpired(end?.at ?? row!.at, now));
    return {at: row?.at ?? now, holder: row?.holder ?? null, jobs: jobs.map(job => ({...job}))};
}

const getActiveIds = (row: LoadRow|undefined) => (row?.jobs ?? []).filter(({end}) => !end).map(({id}) => id);

/** What's saved now, for the runner. Never has an unfinished job that's too old. */
export async function readRow(): Promise<LoadRow> {
    return clean(await LocalStorage.get("load_jobs"), Date.now());
}

/** Every change goes through here. The tasks are only written again when a job starts or ends, the list can be long. */
async function change<T>(fn: (row: LoadRow) => T, added: Record<string, LoadTask[]> = {}): Promise<T> {
    const result = await navigator.locks.request(LockName, async () => {
        const saved = await LocalStorage.get("load_jobs");
        const row = clean(saved, Date.now());
        const result = fn(row);
        const active = getActiveIds(row);
        if (active.join() === getActiveIds(saved).join()) {
            await LocalStorage.set("load_jobs", row);
        } else {
            const tasks = {...await LocalStorage.get("load_tasks"), ...added};
            await LocalStorage.setObject({
                load_jobs: row,
                load_tasks: Object.fromEntries(active.flatMap(id => tasks[id] ? [[id, tasks[id]]] : []))
            });
        }
        return result;
    }) as T;
    announce();
    return result;
}

/** Does nothing while the same list is already loading, in any tab */
export async function startLoadJob({source, what, verb = "load", keepSack = false, games, allCosts}: NewLoadJob, tasks: LoadTask[]): Promise<void> {
    if (!owner) {
        throw new Error("The account of this page isn't known");
    }
    if (tasks.length === 0) {
        return;
    }
    await requireSameAccount(owner); // nothing would go on with it
    const job: LoadJob = {
        id: crypto.randomUUID(), source, verb, what, keepSack,
        page: window.location.href,
        steamId: owner,
        currency: CurrencyManager.storeCurrency,
        next: 0, count: tasks.length, extra: 0,
        sentInTask: 0, more: 0, isSending: false, lost: 0, misses: 0, failed: [], skipped: [], useless: [], pages: null, start: 0,
        ...games ? {games} : {},
        ...allCosts ? {allCosts} : {}
    };
    const isSame = (other: LoadJob) => other.source === source && other.steamId === job.steamId;
    await change(row => {
        const isFirst = getActiveIds(row).length === 0;
        if (row.jobs.some(other => isSame(other) && !other.end)) {
            return;
        }
        row.jobs = [...row.jobs.filter(other => !isSame(other)), job];
        row.at = Date.now();
        row.holder = isFirst ? null : row.holder;
    }, {[job.id]: tasks});
    await refresh();
}

/**
 * For the page that runs the jobs
 * @returns the job after the change. Null when it's gone or ended, or another page took over.
 */
export function mutate(id: string, holder: string, fn: (job: LoadJob) => void): Promise<LoadJob|null> {
    return change(row => {
        const job = row.jobs.find(job => job.id === id && !job.end);
        if (!job || row.holder !== holder) {
            return null;
        }
        fn(job);
        row.at = Date.now();
        return job;
    });
}

/** @returns whether there's anything left to run */
export function takeOver(holder: string): Promise<boolean> {
    return change(row => {
        if (getActiveIds(row).length === 0) {
            return false;
        }
        row.holder = holder;
        row.at = Date.now();
        return true;
    });
}

export function getEnd(reason: LoadEnd["reason"], cause: string|null = null): LoadEnd {
    return {reason, cause, at: Date.now(), isSeen: reason === "stopped"};
}

/** From any page. An answer that's still on its way is saved all the same. */
export async function stopLoadJob(id: string): Promise<void> {
    await change(row => {
        const job = row.jobs.find(job => job.id === id && !job.end);
        if (job) {
            job.end = getEnd("stopped");
        }
    });
    await refresh();
}

/** Steam limits all of them at once */
export async function endAll(reason: LoadEnd["reason"], cause: string): Promise<void> {
    await change(row => {
        for (const job of row.jobs.filter(({end}) => !end)) {
            job.end = getEnd(reason, cause);
        }
    });
}

/** What another account started, its prices could be in another currency */
export async function removeJobsOfOthers(steamId: string): Promise<void> {
    await change(row => {
        row.jobs = row.jobs.filter(job => job.steamId === steamId);
    });
}

/** The user saw how it ended */
export async function closeEnd(id: string): Promise<void> {
    await change(row => {
        const end = row.jobs.find(job => job.id === id)?.end;
        if (end) {
            end.isSeen = true;
        }
    });
}

/** Unfinished, or how the last one ended */
export function getJob(source: LoadSource): LoadJob|null {
    return loads.row?.jobs.find(job => job.source === source) ?? null;
}

let refreshes = 0;

export async function refresh(): Promise<void> {
    const number = ++refreshes;
    const row = await readRow();
    if (number === refreshes) { // the last one that was asked for has the newest
        loads.row = {...row, jobs: row.jobs.filter(({steamId}) => steamId === owner)};
    }
}

/** After an update of the extension this page can't follow a load anymore, another one goes on with it */
export function reportBroken(e: unknown): void {
    console.error(e);
    loads.isBroken = getReloadMessage() !== null;
}

function onChanged(): void {
    refresh()
        .then(() => listeners.forEach(listener => listener()))
        .catch(reportBroken);
}

function announce(): void {
    channel?.postMessage(null);
    onChanged();
}

/** Called after every change, also one in another tab */
export function watchJobs(listener: () => void): void {
    listeners.add(listener);
}

/** Closed while the page is left, or the browser wouldn't keep it for the back button */
export function connect(): void {
    if (!channel) {
        channel = new BroadcastChannel(ChannelName);
        channel.onmessage = onChanged;
    }
    onChanged();
}

export function disconnect(): void {
    channel?.close();
    channel = null;
}

const controls: Map<LoadSource, Set<Element>> = new Map();

/** A button that shows the load itself, so the bar doesn't have to */
export function registerControl(source: LoadSource, node: Element): () => void {
    const nodes = controls.get(source) ?? new Set();
    controls.set(source, nodes.add(node));
    return () => nodes.delete(node);
}

/** A list in a tab that isn't open doesn't count */
export function isShownByControl(source: LoadSource): boolean {
    return Array.from(controls.get(source) ?? []).some(node => node.checkVisibility());
}
