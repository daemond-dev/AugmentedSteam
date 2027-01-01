import type {CardGame, CardPages} from "@Content/Modules/Market/CardValues";

/** The list that started it. Each one has at most one unfinished job. */
export type LoadSource = "packs";

/**
 * One step of a job, with everything it takes to do it on another page. Each one only reads from Steam.
 * None of them may ever buy, sell, craft, turn into gems or trade: they run without the user looking.
 */
export type LoadTask = {
    type: "sack" // the gem price
}|{
    type: "packs", // their lowest listings, as many as fit in one search
    packs: Array<{appid: number, hash: string}>
}|{
    type: "bid",
    appid: number,
    hash: string,
    newerThan?: number, // ignores what was loaded then or before
    needsStatus?: boolean, // whether it can be sold comes first
    checksStatus?: boolean, // the same, but only when nobody sells it
    rememberMissing?: boolean
}|{
    type: "sales",
    hash: string
}|{
    type: "cards",
    games: CardGame[]
};

export interface LoadEnd {
    reason: "done"|"stopped"|"failed"|"limited",
    cause: string|null, // of an error, as it was thrown
    at: number,
    isSeen: boolean
}

export interface LoadJob {
    id: string,
    source: LoadSource,
    verb: "load"|"check",
    what: string, // in the texts, like "newer bids"
    page: string, // where it was started
    steamId: string,
    currency: string,
    keepSack: boolean, // needs a gem price of the same hour, see recordPackResults
    next: number, // index of the current task
    count: number, // of tasks
    extra: number, // requests nobody could know about before
    sentInTask: number,
    isSending: boolean,
    lost: number, // requests in a row that never got an answer because the page was gone
    misses: number, // names Steam didn't know, in a row
    failed: string[], // sales that failed in a row
    skipped: string[], // sales that failed, while others didn't
    pages: CardPages|null, // of a search that takes more than one request
    end?: LoadEnd
}

export type NewLoadJob = Pick<LoadJob, "source"|"what"> & Partial<Pick<LoadJob, "verb"|"keepSack">>;

export interface LoadRow {
    at: number, // of the last sign of life, for all unfinished jobs
    holder: string|null, // the page that runs them
    jobs: LoadJob[]
}

const BulkDelay = 2000; // there can be many, Steam blocks more than about 50 a minute
const SalesDelay = 3500; // Steam is said to allow fewer of these, about 20 a minute

export function getDelay({type}: LoadTask): number {
    return type === "sales" ? SalesDelay : BulkDelay;
}
