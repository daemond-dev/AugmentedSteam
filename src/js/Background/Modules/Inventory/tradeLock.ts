import type {Description, InventoryAsset} from "@Background/Modules/Inventory/_types";

const Hour = 60 * 60 * 1000;
const Day = 24 * Hour;
export const LastZone = 12 * Hour; // UTC-12, where a time on the clock comes last

const Months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * When a trade locked copy is free at the latest, from Steam's "Tradable After: Jan 8, 2027 @ 8:00am" below it.
 * The text has no time zone, and nothing Steam sends with it says which one it is. So this is when that time has come everywhere,
 * a day or so later than it can be. A copy is never called free too early.
 * Null when Steam gives no time, or one in another form.
 * @param at When Steam sent it
 */
export function getTradableAt({owner_descriptions}: Description, at: number): number|null {
    if (!Array.isArray(owner_descriptions)) { // an empty string when there are none
        return null;
    }
    for (const {value} of owner_descriptions) {
        const m = value?.replace(/<[^>]*>/g, "").trim()
            .match(/^Tradable After:\s*(?:(\d{1,2}) ([a-z]{3})|([a-z]{3}) (\d{1,2}))(?:, (\d{4}))? @ (\d{1,2}):(\d{2})\s?([ap])m$/i);
        const month = Months.findIndex(name => name.toLowerCase() === (m?.[2] ?? m?.[3])?.toLowerCase());
        if (!m || month < 0) {
            continue;
        }
        const hour = Number(m[6]) % 12 + (m[8]!.toLowerCase() === "p" ? 12 : 0);
        const getTime = (year: number) => Date.UTC(year, month, Number(m[1] ?? m[4]), hour, Number(m[7])) + LastZone;
        if (m[5]) {
            return getTime(Number(m[5]));
        }
        // Without a year it's the coming one, or just over
        const year = new Date(at).getUTCFullYear();
        return [year - 1, year, year + 1].map(getTime).find(time => time > at - 30 * Day) ?? null;
    }
    return null;
}

/** Items saved by an older version say that a copy is locked, but not until when */
export function isTradeLocked({isTradable, tradableAt}: InventoryAsset, now: number): boolean {
    return !isTradable && !(typeof tradableAt === "number" && tradableAt <= now);
}
