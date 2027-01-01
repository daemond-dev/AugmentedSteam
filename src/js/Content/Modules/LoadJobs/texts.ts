import type {LoadJob, LoadRow} from "@Content/Modules/LoadJobs/types";

export function isFirst(row: LoadRow|null, {id}: LoadJob): boolean {
    return row?.jobs.find(({end}) => !end)?.id === id;
}

export function getProgress({verb, what, next, count, extra, more, games, retries}: Pick<LoadJob, "verb"|"what"|"next"|"count"|"extra"|"more"|"games"|"retries">): string {
    const format = (amount: number) => amount.toLocaleString("en-US");
    const start = `${verb === "check" ? "Checking" : "Loading"} ${what}`;
    if (retries) {
        return `${start}, waiting for a connection`;
    }
    return games
        ? `${start}, ${format(games.left)} of ${format(games.total)} games left`
        : `${start}, request ${format(Math.min(next, count - 1) + extra + 1)} of ${format(count + extra + more)}`;
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export function getPauseText({what}: LoadJob): string {
    return `${capitalize(what)} paused. Open the market to go on.`;
}

export function getEndText({verb, what, count, end}: LoadJob): string {
    return end?.reason === "failed"
        ? `Couldn't ${verb} ${count === 1 ? "the" : "all"} ${what}. Wait a minute, then try again.`
        : `${capitalize(what)} ${verb === "check" ? "checked" : "loaded"}.`;
}

/** Of the page it was started on */
export function getLinkText(page: string): string {
    const {pathname} = new URL(page);
    if (/^\/+tradingcards\/boostercreator/.test(pathname)) {
        return "View packs";
    }
    if (pathname.startsWith("/market")) {
        return "View market";
    }
    return /\/(?:badges|gamecards)(?:\/|$)/.test(pathname) ? "View badges" : "View inventory";
}
