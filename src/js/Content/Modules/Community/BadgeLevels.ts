import CardSets from "@Content/Modules/Market/CardSets";
import LocalStorage from "@Core/Storage/LocalStorage";

export const MaxLevel = 5; // of a normal badge

export type BadgeLevelMap = Record<string, {level: number, changedAt: number}>;

export function getBadgeKey(appid: number, isFoil: boolean): string {
    return isFoil ? `${appid}-foil` : String(appid);
}

// Saved next to the levels once every page was loaded, so that it goes wherever they go and is removed with them
const AllLoaded = "all";

/** Levels of the user's own game badges, saved from the pages they open */
export default class BadgeLevels {

    static async getSaved(steamId: string): Promise<BadgeLevelMap> {
        const saved = await LocalStorage.get("badge_levels");
        return saved?.steamId === steamId
            ? saved.levels
            : (await LocalStorage.get("badge_levels_others"))?.[steamId] ?? {};
    }

    private static async save(steamId: string, levels: Record<string, number>): Promise<void> {
        if (Object.keys(levels).length === 0) {
            return;
        }
        // Several badge pages can be opened at once
        await navigator.locks.request("as_badge_levels", async () => {
            const saved = {...await this.getSaved(steamId)};
            for (const [key, level] of Object.entries(levels)) {
                const previous = saved[key];
                // They never go down, a lower one comes from an old copy of the page
                if (!previous || level > previous.level) {
                    saved[key] = {level, changedAt: previous ? Date.now() : 0};
                }
            }
            // The levels of another account are put aside, they're still right when it signs in again
            const last = await LocalStorage.get("badge_levels");
            if (last && last.steamId !== steamId) {
                const {[steamId]: _, ...others} = await LocalStorage.get("badge_levels_others") ?? {};
                await LocalStorage.set("badge_levels_others", {...others, [last.steamId]: last.levels});
            }
            await LocalStorage.set("badge_levels", {steamId, levels: saved});
        });
    }

    /** Steam lists every badge the user made. After every page was loaded, the other ones are at level 0. */
    static async saveAllLoaded(steamId: string): Promise<void> {
        await this.save(steamId, {[AllLoaded]: 0});
    }

    static isAllLoaded(levels: BadgeLevelMap): boolean {
        return AllLoaded in levels;
    }

    /** Null when the page doesn't say */
    private static parseLevel(node: ParentNode): number|null {
        // "Level 2, 200 XP", on the only line without a class
        const info = node.querySelector(".badge_current .badge_info_description > div:not([class])");
        const level = info?.textContent?.match(/\d+/);
        if (level) {
            return Number(level[0]);
        }
        return node.querySelector(".badge_empty_circle") ? 0 : null;
    }

    static async saveFromBadgesPage(dom: ParentNode, steamId: string): Promise<void> {
        const levels: Record<string, number> = {};
        const sizes: Map<number, number> = new Map();

        for (const row of dom.querySelectorAll(".badge_row")) {
            const href = row.querySelector(".badge_row_overlay")?.getAttribute("href") ?? "";
            const appid = Number(href.match(/\/gamecards\/(\d+)/)?.[1]);
            if (!appid) {
                continue;
            }

            const level = this.parseLevel(row);
            if (level !== null) {
                levels[getBadgeKey(appid, /[?&]border=1/.test(href))] = level;
            }

            // "7 of 8 cards collected", some languages put the total first
            const progress = row.querySelector(".badge_progress_info")?.textContent?.match(/\d+/g);
            if (progress?.length === 2) {
                sizes.set(appid, Math.max(...progress.map(Number)));
            }
        }

        await this.save(steamId, levels);
        await CardSets.saveFromBadges(sizes);
    }

    static async saveFromGamePage(dom: ParentNode, steamId: string, appid: number, isFoil: boolean): Promise<void> {
        const level = this.parseLevel(dom);
        if (level !== null) {
            await this.save(steamId, {[getBadgeKey(appid, isFoil)]: level});
        }
    }
}
