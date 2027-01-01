import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
import LocalStorage from "@Core/Storage/LocalStorage";

const LockName = "as_pack_results";
const Day = 24 * 60 * 60 * 1000;
export const MaxChecks = 5;
export const RepeatChecks = 3; // of the last five days, a pack with a profit this often has buyers again and again
const MaxAge = 90 * Day;

/** What a pack's bid came to on one day. All amounts are in hundredths. */
export interface PackCheck {
    at: number, // when the bid was loaded
    now: number|null, // profit sold to the highest bid, null without a bid that pays
    listed: number|null, // profit if listed, null when its sales weren't loaded
    flip: number|null, // bought at the highest bid and listed
    sack: number // the price of a sack of gems, the cost of the pack moves with it
}

export type PackChecks = Record<string, PackCheck[]>; // by app id, newest last

type Saved = Record<string, PackChecks>; // by currency

/** Somebody paid this: sold to the highest bid */
export function isBidProfit({now}: PackCheck): boolean {
    return (now ?? 0) > 0;
}

/** Crafted and sold, either to the highest bid or listed. The second one is worked out from past sales, nobody paid it. */
export function isCraftProfit(check: PackCheck): boolean {
    return isBidProfit(check) || (check.listed ?? 0) > 0;
}

export function isFlipProfit({flip}: PackCheck): boolean {
    return (flip ?? 0) > 0;
}

/** On the user's calendar */
function isSameDay(a: number, b: number): boolean {
    return new Date(a).toDateString() === new Date(b).toDateString();
}

/**
 * What a booster pack's bid came to on the last few days it was loaded, one result a day.
 * They say which packs to check first and which showed a profit before. An old result is never shown as a profit to be made now.
 */
export default class PackResults {

    /** An older version saved one currency only, and dropped it when another one came */
    private static async getSaved(): Promise<Saved> {
        const saved = await LocalStorage.get("pack_results") as Saved|{currency: string, packs: PackChecks}|undefined;
        if (!saved) {
            return {};
        }
        return typeof saved.currency === "string" ? {[saved.currency]: saved.packs as PackChecks} : saved as Saved;
    }

    static async getAll(): Promise<PackChecks> {
        return (await this.getSaved())[CurrencyManager.storeCurrency] ?? {};
    }

    /**
     * One check for each day a bid was loaded, or five loads in an afternoon would look like five days of profit.
     * A newer bid of the same day takes the place of the earlier one.
     * Reading the same bid again changes nothing, except that sales loaded later fill in the profit if listed.
     * Sales that are missing or stale never take a number away.
     * @returns what's saved now, null when nothing changed
     */
    static async record(results: Array<{appid: number, check: PackCheck}>): Promise<PackChecks|null> {
        if (results.length === 0) {
            return null;
        }
        const currency = CurrencyManager.storeCurrency;
        return navigator.locks.request(LockName, async () => {
            const saved = await this.getSaved();
            const packs = {...saved[currency]};
            let hasChanged = false;

            for (const {appid, check} of results) {
                const checks = packs[appid] ?? [];
                const last = checks[checks.length - 1];
                if (last && check.at < last.at) {
                    continue; // another tab saved a newer one
                }
                if (last && check.at === last.at) {
                    const merged = {...check, listed: check.listed ?? last.listed, flip: check.flip ?? last.flip};
                    if (last.now === merged.now && last.listed === merged.listed && last.flip === merged.flip) {
                        continue;
                    }
                    packs[appid] = [...checks.slice(0, -1), merged];
                } else if (last && isSameDay(last.at, check.at)) {
                    packs[appid] = [...checks.slice(0, -1), check];
                } else {
                    packs[appid] = [...checks, check].slice(-MaxChecks);
                }
                hasChanged = true;
            }
            if (!hasChanged) {
                return null;
            }

            const oldest = Date.now() - MaxAge;
            const kept = Object.fromEntries(Object.entries(packs)
                .map(([appid, checks]) => [appid, checks.filter(({at}) => at > oldest)] as const)
                .filter(([, checks]) => checks.length > 0));
            await LocalStorage.set("pack_results", {...saved, [currency]: kept});
            return kept;
        });
    }
}
