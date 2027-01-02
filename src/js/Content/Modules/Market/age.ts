const Minute = 60 * 1000;
const Hour = 60 * Minute;
const Day = 24 * Hour;

/** Prices count as current for this long. Lists that keep older ones show their age. */
export const FreshAge = Hour;

/** Saved prices, bids and sales stay until newer ones replace them, or for this long. Lists show their age. */
export const KeepAge = 180 * Day;

/**
 * When a saved number should be loaded again, by how often the item sells. It's still shown after that.
 * Filling in an order or a price to sell at doesn't go by these, that always needs a new number.
 */
export const StaleAges = {busy: 6 * Hour, daily: Day, weekly: 3 * Day, slow: 7 * Day};

export const ListAge = Day; // the same for the user's buy orders and the pages of the badge list

/** Whether a number that was loaded then needs its age shown. Null is one that was just loaded. */
export function isOld(loadedAt: number|null|undefined, now: number, maxAge: number = FreshAge): boolean {
    return typeof loadedAt === "number" && loadedAt <= now - maxAge;
}

/** Anything saved that says itself how long it's good for */
export function isStale({staleAt}: {staleAt: number}, now: number): boolean {
    return staleAt <= now;
}

/**
 * A bid that was the same for three days likely will be for the next three
 * @param age See getStaleAges
 * @param steadySince When the same bid was first loaded
 */
export function getBidStaleAt(loadedAt: number, age: number, steadySince: number = loadedAt): number {
    return loadedAt + Math.max(age, Math.min(StaleAges.slow, loadedAt - steadySince));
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

/** "2 minutes to 3 hours ago", "6 to 12 minutes ago", or one time when both read the same */
export function formatAgeRange(oldest: number, newest: number, now: number): string {
    const [from, to] = [newest, oldest].map(time => now - time < Minute ? "just now" : formatAge(time, now)) as [string, string];
    if (from === to) {
        return to;
    }
    const [count, unit] = from.split(" ") as [string, string];
    return `${to.includes(unit.replace(/s$/, "")) ? count : from.replace(/ ago$/, "")} to ${to}`;
}

/** "Checked just now.", for the line above a list whose rows have their own times when they're older */
export function formatChecked(times: number[], now: number): string {
    return times.length > 0 ? `Checked ${formatAgeRange(Math.min(...times), Math.max(...times), now)}.` : "";
}

/** Whole days since then, 0 for today */
export function getDaysSince(time: number, now: number): number {
    return Math.max(0, Math.floor((now - time) / Day));
}

const LongGap = 7; // days

/**
 * The longest time between two sales, when it's worth a line.
 * Not when the item has gone longer without a sale since the last one, the days since then already say that.
 */
export function getLongGap(longestGap: number|null|undefined, lastSaleAt: number|null|undefined, now: number): number|null {
    if (typeof longestGap !== "number" || longestGap < LongGap) {
        return null;
    }
    return typeof lastSaleAt === "number" && getDaysSince(lastSaleAt, now) >= longestGap ? null : longestGap;
}
