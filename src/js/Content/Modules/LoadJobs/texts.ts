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

/** What went wrong, from an error as it was thrown. Empty for one of our own, its text isn't for the user. */
function getReason(cause: string): string {
    const status = /^HTTP (\d+)/.exec(cause)?.[1];
    if (status) {
        return `Steam answered with error ${status}.`;
    }
    if (cause === "Failed to fetch") {
        return "Steam couldn't be reached.";
    }
    return /^(?:Unsuccessful|Failed to load data|Unexpected|Steam didn't return)/.test(cause) ? "Steam's answer had no data." : "";
}

/** Between what failed and what to do about it */
export function addReason(message: string, cause: string|null|undefined): string {
    const reason = getReason(cause ?? "");
    return !reason || message.includes(reason) ? message : message.replace(/ (?=(?:Wait a minute|Try again)\b)/, ` ${reason} `);
}

export function getEndText({verb, what, count, end}: LoadJob): string {
    return end?.reason === "failed"
        ? addReason(`Couldn't ${verb} ${count === 1 ? "the" : "all"} ${what}. Wait a minute, then try again.`, end.cause)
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
