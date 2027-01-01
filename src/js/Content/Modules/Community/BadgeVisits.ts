import LocalStorage from "@Core/Storage/LocalStorage";

const KeepAge = 30 * 24 * 60 * 60 * 1000;

/** A card without the suffix some have, to compare it with a name on a page */
export function getPlainHash(marketHash: string): string {
    return marketHash.replace(/ \(Trading Card\)$/, "");
}

export interface BadgeVisit {
    at: number, // when Steam made the page
    size: number,
    missing: Array<{
        hash: string, // see getPlainHash
        icon: string|null
    }>,
    missingAt?: Record<string, number> // by hash, when a card was last missing, also of those the user has again. See save.
}

/** Which cards of a game the user didn't have when its badge page was last open. The page with all badges doesn't name them. */
export default class BadgeVisits {

    static async getAll(steamId: string): Promise<Map<number, BadgeVisit>> {
        return new Map(Object.entries((await LocalStorage.get("badge_visits"))?.[steamId] ?? {})
            .map(([appid, visit]) => [Number(appid), visit]));
    }

    /** When each card was last missing. Every copy from before that was made into a badge, sold or traded. */
    static async getMissingTimes(steamId: string, appid: number): Promise<Record<string, number>> {
        return (await LocalStorage.get("badge_visits"))?.[steamId]?.[appid]?.missingAt ?? {};
    }

    static async save(steamId: string, appid: number, visit: BadgeVisit): Promise<void> {
        await navigator.locks.request("as_badge_visits", async () => {
            const oldest = Date.now() - KeepAge;
            const all = await LocalStorage.get("badge_visits") ?? {};
            const visits = Object.fromEntries(Object.entries(all[steamId] ?? {}).filter(([, {at}]) => at > oldest));
            const saved = visits[appid];
            if (saved && saved.at > visit.at) {
                return; // this page is an older copy
            }
            visits[appid] = {
                ...visit,
                missingAt: {...saved?.missingAt, ...Object.fromEntries(visit.missing.map(({hash}) => [hash, visit.at]))}
            };
            await LocalStorage.set("badge_visits", {...all, [steamId]: visits});
        });
    }
}
