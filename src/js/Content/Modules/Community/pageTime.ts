export function isFromHistory(): boolean {
    const [entry] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
    return entry?.type === "back_forward";
}

/** When Steam made this page. The back button can show it as it was, in a new document. */
export function getPageTime(): number {
    const key = `as_page_time_${location.pathname}${location.search}`;
    if (isFromHistory()) {
        return Number(sessionStorage.getItem(key) ?? performance.timeOrigin);
    }
    sessionStorage.setItem(key, String(performance.timeOrigin));
    return performance.timeOrigin;
}

/** Every time Steam can have made this page. After the back button it's an old copy or a new one, and nothing says which. */
export function getPageTimes(): number[] {
    return Array.from(new Set([getPageTime(), performance.timeOrigin]));
}
