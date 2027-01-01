import {recordPackResults} from "@Content/Features/Community/BoosterCreator/packResults";
import type {LoadJob, LoadTask} from "@Content/Modules/LoadJobs/types";
import {isOld} from "@Content/Modules/Market/age";
import CardValues, {type CardPages} from "@Content/Modules/Market/CardValues";
import {SackHash} from "@Content/Modules/Market/sackHash";
import ItemPrices from "@Content/Modules/Market/ItemPrices";
import MarketBids, {ItemNotFoundError} from "@Content/Modules/Market/MarketBids";
import MarketStatus from "@Content/Modules/Market/MarketStatus";
import SoldCounts from "@Content/Modules/Market/SoldCounts";
import type {QueueOptions} from "@Content/Modules/Market/SteamQueue";

const CommunityAppid = 753;
const MaxMisses = 5; // in a row, by then something else could be wrong

export interface TaskResult {
    isDone: boolean,
    misses?: number,
    pages?: CardPages|null
}

type RunOptions = QueueOptions & Required<Pick<QueueOptions, "canSend">>;

/**
 * Sends one request at most, so the user can stop it or leave the page after each one.
 * A task that needs more runs again and finds its earlier answers saved.
 */
export default async function runTask(task: LoadTask, job: LoadJob, options: RunOptions): Promise<TaskResult> {
    switch (task.type) {
        case "sack":
            await loadSack(job, options);
            return {isDone: true};
        case "packs":
            await ItemPrices.loadPacks(task.packs, options);
            return {isDone: true};
        case "sales":
            await SoldCounts.loadRecent(CommunityAppid, task.hash, options);
            return {isDone: true};
        case "cards": {
            const pages = await CardValues.loadPage(task.games, job.pages, options);
            return {isDone: pages === null, pages};
        }
        case "bid": return loadBid(task, job, options);
        default: throw new Error("This kind of load isn't known"); // from another version
    }
}

async function loadSack({currency}: LoadJob, options: RunOptions): Promise<void> {
    const sack = await MarketBids.getSavedOrFetch(CommunityAppid, SackHash, undefined, {currency, ...options});
    if (sack.currency !== currency) {
        throw new Error(`The gem price isn't in ${currency}`);
    }
}

async function loadBid(
    {appid, hash, newerThan, needsStatus = false, checksStatus = false, rememberMissing = false}: LoadTask & {type: "bid"},
    job: LoadJob,
    options: RunOptions
): Promise<TaskResult> {
    const {currency, keepSack, misses, steamId} = job;
    if (keepSack) {
        // A long load outlasts the hour of the gem price. The costs need a current one, and so do the results that are saved.
        const sack = await MarketBids.getKeptSack();
        if (sack && isOld(sack.loadedAt, Date.now())) {
            await recordPackResults(steamId).catch(e => console.error(e));
            await loadSack(job, options);
            return {isDone: false};
        }
        if (misses >= MaxMisses) {
            await MarketBids.fetch(CommunityAppid, SackHash, options); // fails too when it isn't about the names
            return {isDone: true, misses: 0};
        }
    }

    let isSent = false;
    const once: RunOptions = {...options, canSend: async () => isSent = await options.canSend()};
    try {
        if (needsStatus) {
            const canBeSold = await MarketStatus.getSavedOrFetch(appid, hash, once);
            if (!canBeSold) {
                return {isDone: true, misses: 0};
            }
            if (isSent) {
                return {isDone: false};
            }
        }
        const bid = await MarketBids.getSavedOrFetch(appid, hash, undefined, {currency, newerThan, rememberMissing, ...once});
        if (bid.currency !== currency) {
            throw new Error(`The bid isn't in ${currency}`);
        }
        if (checksStatus && bid.lowestListing <= 0) {
            if (isSent) {
                return {isDone: false};
            }
            await MarketStatus.getSavedOrFetch(appid, hash, once);
        }
    } catch (e) {
        // A renamed game's pack has a different name, that's only known when one is for sale
        if (!(e instanceof ItemNotFoundError)) {
            throw e;
        }
        return {isDone: !keepSack || misses + 1 < MaxMisses, misses: misses + 1};
    }
    return {isDone: true, misses: 0};
}
