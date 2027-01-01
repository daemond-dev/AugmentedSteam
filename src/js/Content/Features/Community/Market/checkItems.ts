import type {BookItem} from "@Content/Modules/Market/loadBooks";

export interface CheckItem extends BookItem {
    overdue: number, // see getOverdue
    isBeaten: boolean // outbid or outpriced, a newer answer seldom changes that
}

/** How much of the time it's good for has passed, 1 when it just became stale. Infinity for what was never loaded. */
export function getOverdue(loaded: {loadedAt: number, staleAt: number}|null, now: number): number {
    return loaded ? (now - loaded.loadedAt) / (loaded.staleAt - loaded.loadedAt) : Infinity;
}

/** The ones that matter most first, the user can stop halfway */
export function sortByNeed(items: CheckItem[]): CheckItem[] {
    return [...items].sort((a, b) => Number(a.isBeaten) - Number(b.isBeaten) || (b.overdue - a.overdue || 0));
}
