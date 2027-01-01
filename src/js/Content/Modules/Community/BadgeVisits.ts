import LocalStorage from "@Core/Storage/LocalStorage";

const KeepAge = 30 * 24 * 60 * 60 * 1000;

/** A card without the suffix some have, to compare it with a name on a page */
export function getPlainHash(marketHash: string): string {
    return marketHash.replace(/ \(Trading Card\)$/, "");
}

export interface BadgeVisit {
    steamId: string,
    at: number, // when Steam made the page
    size: number,
    missing: Array<{
        hash: string, // see getPlainHash
        icon: string|null
    }>
}

/** Which cards of a game the user didn't have when its badge page was last open. The page with all badges doesn't name them. */
export default class BadgeVisits {

    static async getAll(steamId: string): Promise<Map<number, BadgeVisit>> {
        return new Map(Object.entries(await LocalStorage.get("badge_visits") ?? {})
            .filter(([, visit]) => visit.steamId === steamId)
            .map(([appid, visit]) => [Number(appid), visit]));
    }

    static async save(appid: number, visit: BadgeVisit): Promise<void> {
        await navigator.locks.request("as_badge_visits", async () => {
            const oldest = Date.now() - KeepAge;
            const visits = Object.fromEntries(Object.entries(await LocalStorage.get("badge_visits") ?? {}).filter(([, {at}]) => at > oldest));
            const saved = visits[appid];
            if (saved?.steamId === visit.steamId && saved.at > visit.at) {
                return; // this page is an older copy
            }
            visits[appid] = visit;
            await LocalStorage.set("badge_visits", visits);
        });
    }
}
