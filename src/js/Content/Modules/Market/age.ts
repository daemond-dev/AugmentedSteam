const Minute = 60 * 1000;
const Hour = 60 * Minute;
const Day = 24 * Hour;

/** Prices count as current for this long. Lists that keep older ones show their age. */
export const FreshAge = Hour;

/** Whether a number that was loaded then needs its age shown. Null is one that was just loaded. */
export function isOld(loadedAt: number|null|undefined, now: number): boolean {
    return typeof loadedAt === "number" && loadedAt <= now - FreshAge;
}

function plural(count: number, unit: string): string {
    return `${count} ${unit}${count === 1 ? "" : "s"}`;
}

/** "3 hours ago" */
export function formatAge(loadedAt: number, now: number): string {
    const age = Math.max(0, now - loadedAt);
    if (age < Hour) {
        return `${plural(Math.max(1, Math.floor(age / Minute)), "minute")} ago`;
    }
    return age < 2 * Day ? `${plural(Math.floor(age / Hour), "hour")} ago` : `${plural(Math.floor(age / Day), "day")} ago`;
}

/** Whole days since then, 0 for today */
export function getDaysSince(time: number, now: number): number {
    return Math.max(0, Math.floor((now - time) / Day));
}
