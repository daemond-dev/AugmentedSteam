import {getMaxPrice} from "@Content/Features/Community/BoosterCreator/gemList";
import {recordPackResults} from "@Content/Features/Community/BoosterCreator/packResults";
import type {LoadJob, LoadTask} from "@Content/Modules/LoadJobs/types";
import {getCardName} from "@Content/Modules/Community/MissingCards";
import RequestData from "@Content/Modules/Data/RequestData";
import HTML from "@Core/Html/Html";
import {isOld} from "@Content/Modules/Market/age";
import CardValues, {type CardPages} from "@Content/Modules/Market/CardValues";
import CardNames from "@Content/Modules/Market/CardNames";
import GameMarkets from "@Content/Modules/Market/GameMarkets";
import GemItems from "@Content/Modules/Market/GemItems";
import {SackHash} from "@Content/Modules/Market/sackHash";
import ItemPrices from "@Content/Modules/Market/ItemPrices";
import MarketBids, {ItemNotFoundError} from "@Content/Modules/Market/MarketBids";
import {MaxResultsPerPage} from "@Content/Modules/Market/MarketSearch";
import MarketHistory, {EventsPerPage} from "@Content/Modules/Market/MarketHistory";
import MarketStatus from "@Content/Modules/Market/MarketStatus";
import SoldCounts from "@Content/Modules/Market/SoldCounts";
import SteamQueue, {type QueueOptions} from "@Content/Modules/Market/SteamQueue";

const CommunityAppid = 753;
const MaxMisses = 5; // in a row, by then something else could be wrong

export interface TaskResult {
    isDone: boolean,
    misses?: number,
    isPartial?: boolean, // ended before everything was loaded, so nothing says that it was
    isUseless?: boolean, // see LoadJob.useless
    pages?: CardPages|null,
    hash?: string, // see LoadJob.hash
    start?: number,
    more?: number, // requests, 1 unless it says so
    left?: number // games of this task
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
            await SoldCounts.loadRecent(CommunityAppid, task.hash, {...options, newerThan: task.newerThan});
            return {isDone: true};
        case "cards":
            return getSearchResult(await CardValues.loadPage(task.games, job.pages, options));
        case "markets": return checkMarkets(task, job, options);
        case "prices":
            return getSearchResult(await ItemPrices.loadPage(task.search, job.pages, options));
        case "ownSack":
            await ItemPrices.loadSack(options);
            return {isDone: true};
        case "cheapest": return loadCheapest(task, job, options);
        case "itemTypes":
            await GemItems.loadItemTypes(task.hashes, options);
            return {isDone: true};
        case "gems":
            await GemItems.loadGems(task.hash, options);
            return {isDone: true};
        case "history": {
            let left = 0; // at most, it ends at what an earlier load found
            const totals = await MarketHistory.loadPage(job.steamId, options, (loaded, available) => left = available - loaded);
            const remaining = (task.maxPages ?? Infinity) - job.sentInTask - 1;
            return {
                isDone: totals !== null || remaining <= 0,
                isPartial: totals === null,
                more: Math.min(remaining, Math.max(1, Math.ceil(left / EventsPerPage)))
            };
        }
        case "bid": return loadBid(task, job, options);
        default: throw new Error("This kind of load isn't known"); // from another version
    }
}

/** The start is 0 for the search and then the number of the game, from 1 */
async function checkMarkets({games}: LoadTask & {type: "markets"}, {start, hash: card}: LoadJob, options: RunOptions): Promise<TaskResult> {
    const packs = await ItemPrices.getSavedPacks();
    if (start === 0 && games.some(({appid}) => !packs.has(appid))) {
        await ItemPrices.loadPacks(games, options);
        return goOn(1);
    }

    for (let number = Math.max(start, 1); number <= games.length; number++) {
        const {appid, hash, url} = games[number - 1]!;
        if (!await isOpenQuestion(appid)) {
            continue;
        }
        if (!(await MarketBids.getAllMissing(CommunityAppid)).has(hash)) {
            await loadStatus(hash, options);
            return goOn(number); // comes back for a card when Steam doesn't know this name
        }
        // Packs of renamed games keep the old name, a card's name is current
        const name = (number === start && card) || (await CardNames.getSaved())[appid]?.[0];
        if (!name) {
            const found = await loadCardHash({appid, url}, options);
            return found ? {...await goOn(number), isDone: false, hash: found} : goOn(number + 1);
        }
        await loadStatus(name, options);
        return goOn(number + 1);
    }
    return {isDone: true};

    /** Nobody sells its packs and nothing says whether that's because of a closed market */
    async function isOpenQuestion(appid: number): Promise<boolean> {
        return (await ItemPrices.getSavedPacks()).get(appid)?.value === null && !(await GameMarkets.getSaved()).has(appid);
    }

    async function goOn(next: number): Promise<TaskResult> {
        const open = await Promise.all(games.slice(next - 1).map(({appid}) => isOpenQuestion(appid)));
        const more = open.filter(Boolean).length;
        return {isDone: more === 0, start: next, more};
    }
}

async function loadStatus(hash: string, options: RunOptions): Promise<void> {
    await MarketStatus.getSavedOrFetch(CommunityAppid, hash, options).catch(e => {
        if (!(e instanceof ItemNotFoundError)) { // renamed games' packs keep their old name
            throw e;
        }
    });
}

/** The name of a card on its badge page. Steam's link to buy the missing ones has exact names, the cards themselves are in the user's language. */
async function loadCardHash({appid, url}: {appid: number, url: string}, options: RunOptions): Promise<string|null> {
    const dom = HTML.toDom(await SteamQueue.run(() => RequestData.getText(new URL(url)), options));
    const link = dom.querySelector<HTMLAnchorElement>('a[href*="/market/multibuy"]');
    const exact = link && new URL(link.href).searchParams.get("items[]");
    const card = dom.querySelector(".badge_card_set_card");
    const name = card && getCardName(card);
    return exact || (name ? `${appid}-${name}` : null);
}

function getSearchResult(pages: CardPages|null): TaskResult {
    return pages
        ? {isDone: false, pages, more: Math.max(1, Math.ceil((pages.total - pages.results.length) / MaxResultsPerPage))}
        : {isDone: true, pages};
}

async function loadSack({currency}: LoadJob, options: RunOptions): Promise<void> {
    const sack = await MarketBids.getSavedOrFetch(CommunityAppid, SackHash, undefined, {currency, ...options});
    if (sack.currency !== currency) {
        throw new Error(`The gem price isn't in ${currency}`);
    }
}

async function loadCheapest({kind, games}: LoadTask & {type: "cheapest"}, {start, currency}: LoadJob, options: RunOptions): Promise<TaskResult> {
    const sack = await MarketBids.getKeptSack();
    if (sack?.currency !== currency) {
        throw new Error(`The gem price isn't in ${currency}`);
    }
    // One limit for all of them, except for foil cards: how many gems those give differs more between games
    const highest = Math.max(...games.map(({gems}) => gems));
    const maxPrices = new Map(games.map(({appid, gems}) => [appid, getMaxPrice(kind === "foils" ? gems : highest, sack)]));
    const next = await GemItems.loadCheapest(kind, maxPrices, start, options);
    if (next === null) {
        return {isDone: true};
    }
    const saved = await GemItems.getSaved(kind);
    return {isDone: false, start: next, left: games.filter(({appid}) => !saved.has(appid)).length};
}

async function loadBid(
    {appid, hash, currency: wanted, newerThan, needsStatus = false, checksStatus = false, rememberMissing = false}: LoadTask & {type: "bid"},
    job: LoadJob,
    options: RunOptions
): Promise<TaskResult> {
    const {keepSack, misses, steamId} = job;
    const currency = wanted ?? job.currency;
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
            if (wanted) {
                return {isDone: true, misses: 0, isUseless: true};
            }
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
        return {isDone: !keepSack || misses + 1 < MaxMisses, misses: misses + 1, isUseless: wanted !== undefined};
    }
    return {isDone: true, misses: 0};
}
