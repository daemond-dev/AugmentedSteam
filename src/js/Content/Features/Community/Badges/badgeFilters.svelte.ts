/** Which badges the list shows, and how many of each kind are on the page */
export class BadgeFilters {
    onlyDrops: boolean = $state(false);
    showCovered: boolean = $state(true); // the user has the highest bid on every missing card
    showClosed: boolean = $state(false);
    showFinished: boolean = $state(true); // without cards for the next level or bids on them, so there is nothing to buy
    showOthers: boolean = $state(false); // the badges of the other pages are in the list
    hasOthers: boolean = $state(false); // there are other pages
    covered: number = $state(0);
    closed: number = $state(0);
    finished: number = $state(0);
    hidden: number = $state(0);
    allPages: number|null = $state(null); // requests for the badges on the other pages, null when they're in the list
    unfinishedPages: number|null = $state(null); // the same for unfinished badges, at most
}

export function getRequestsText(requests: number|null, isAtMost: boolean = false): string {
    return requests ? ` (${isAtMost && requests > 1 ? "up to " : ""}${requests} ${requests === 1 ? "request" : "requests"})` : "";
}
