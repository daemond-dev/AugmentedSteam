import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
import LocalStorage from "@Core/Storage/LocalStorage";

const LockName = "as_pack_results";
const Day = 24 * 60 * 60 * 1000;
export const MaxChecks = 5;
export const RepeatChecks = 3; // of the last five, a pack with a profit this often has buyers again and again
const MaxAge = 90 * Day;

/** What one load of a pack's bid came to. All amounts are in hundredths. */
export interface PackCheck {
    at: number, // when the bid was loaded
    now: number|null, // profit sold to the highest bid, null without a bid that pays
    listed: number|null, // profit if listed, null when its sales weren't loaded
    flip: number|null, // bought at the highest bid and listed
    sack: number // the price of a sack of gems, the cost of the pack moves with it
}

export type PackChecks = Record<string, PackCheck[]>; // by app id, newest last

/** Crafted and sold, either to the highest bid or listed */
export function isCraftProfit({now, listed}: PackCheck): boolean {
    return (now ?? 0) > 0 || (listed ?? 0) > 0;
}

export function isFlipProfit({flip}: PackCheck): boolean {
    return (flip ?? 0) > 0;
}

/**
 * The results of the last few times a booster pack's bid was loaded.
 * They say which packs to check first and which made a profit before. An old result is never shown as a profit to be made now.
 */
export default class PackResults {

    static async getAll(): Promise<PackChecks> {
        const saved = await LocalStorage.get("pack_results");
        return saved?.currency === CurrencyManager.storeCurrency ? saved.packs : {};
    }

    /**
     * One check for each time a bid was loaded. Reading the same bid again changes nothing,
     * except that sales loaded later fill in the profit if listed.
     * @returns what's saved now, null when nothing changed
     */
    static async record(results: Array<{appid: number, check: PackCheck}>): Promise<PackChecks|null> {
        if (results.length === 0) {
            return null;
        }
        const currency = CurrencyManager.storeCurrency;
        return navigator.locks.request(LockName, async () => {
            const saved = await LocalStorage.get("pack_results");
            const packs = saved?.currency === currency ? {...saved.packs} : {};
            let hasChanged = false;

            for (const {appid, check} of results) {
                const checks = packs[appid] ?? [];
                const last = checks[checks.length - 1];
                if (last && check.at < last.at) {
                    continue; // another tab saved a newer one
                }
                if (last && check.at === last.at) {
                    if (last.now === check.now && last.listed === check.listed && last.flip === check.flip) {
                        continue;
                    }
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
            await LocalStorage.set("pack_results", {currency, packs: kept});
            return kept;
        });
    }
}
