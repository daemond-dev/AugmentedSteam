import type {AllCosts} from "@Content/Features/Community/Badges/allCosts";
import type {CardGame, CardPages} from "@Content/Modules/Market/CardValues";
import type {GemItemKind} from "@Content/Modules/Market/GemItems";
import type {PriceSearch} from "@Content/Modules/Market/ItemPrices";

/** The list that started it. Each one has at most one unfinished job. */
export type LoadSource = "packs"|"ownPacks"|"badgeUpdate"|"badgeBids"|"badgeNames"|"badgeCosts"|"closedMarkets"|"orders"|"listings"|"itemPrices"|"gemItems"|"history";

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
    currency?: string, // of the order it's for. Steam not having a bid in it is an answer too, see LoadJob.useless.
    newerThan?: number, // ignores what was loaded then or before
    needsStatus?: boolean, // whether it can be sold comes first
    checksStatus?: boolean, // the same, but only when nobody sells it
    rememberMissing?: boolean
}|{
    type: "markets", // whether each game's cards can still be sold. One search finds the open ones, the rest take a request each.
    games: Array<{appid: number, hash: string, url: string}> // the hash of its pack, the page of its badge
}|{
    type: "sales",
    hash: string,
    newerThan?: number // the same as for a bid
}|{
    type: "cards",
    games: CardGame[]
}|{
    type: "prices", // of the user's items
    search: PriceSearch
}|{
    type: "ownSack" // the gem price, as one of the user's items
}|{
    type: "cheapest", // item of each game that gives gems
    kind: GemItemKind,
    games: Array<{appid: number, gems: number}> // what it can cost depends on the gem price
}|{
    type: "itemTypes", // what it takes to ask for their gems
    hashes: string[]
}|{
    type: "gems",
    hash: string
}|{
    type: "history", // of the market, 50 events at a time
    maxPages?: number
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
    more: number, // requests the current task still needs, as far as that's known
    isSending: boolean,
    lost: number, // requests in a row that never got an answer because the page was gone
    retries?: number, // in a row without a connection
    misses: number, // names Steam didn't know, in a row
    failed: string[], // items whose sales or gems failed in a row
    skipped: string[], // the same, while others didn't fail
    useless: string[], // keys of items that Steam has no bid for in the right currency, asking again changes nothing
    pages: CardPages|null, // of a search that takes more than one request
    hash?: string, // what the current task found to ask about
    start: number, // where the next one starts, for a search that only keeps the cheapest ones
    games?: {left: number, total: number}, // for the progress, when nobody knows how many requests it takes
    allCosts?: AllCosts, // saved at the end
    end?: LoadEnd
}

export type NewLoadJob = Pick<LoadJob, "source"|"what"> & Partial<Pick<LoadJob, "verb"|"keepSack"|"games"|"allCosts">>;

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
