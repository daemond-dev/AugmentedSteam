/** Which badges the list shows, and how many of each kind are on the page */
export class BadgeFilters {
    // A badge only has to fit one of these three
    onlyDuplicates: boolean = $state(false);
    onlyReady: boolean = $state(false); // every card of the next level is there
    onlyDrops: boolean = $state(false);
    showCovered: boolean = $state(true); // the user has the highest bid on every missing card
    showClosed: boolean = $state(false);
    showFinished: boolean = $state(true); // without cards for the next level or bids on them, so there is nothing to buy
    showOthers: boolean = $state(false); // the badges of the other pages are in the list
    hasOthers: boolean = $state(false); // there are other pages
    covered: number = $state(0);
    closed: number = $state(0);
    finished: number = $state(0);
    duplicates: number|null = $state(null); // null when the user's items aren't loaded
    ready: number = $state(0);
    total: number = $state(0);
    shown: number = $state(0);
    isBinder: boolean = $state(false);
    allPages: number|null = $state(null); // requests for the badges on the other pages, null when they're in the list
    unfinishedPages: number|null = $state(null); // the same for unfinished badges, at most
}

export function getRequestsText(requests: number|null, isAtMost: boolean = false): string {
    return requests ? ` (${isAtMost && requests > 1 ? "up to " : ""}${requests} ${requests === 1 ? "request" : "requests"})` : "";
}
