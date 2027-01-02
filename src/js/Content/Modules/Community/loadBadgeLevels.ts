import {type InventoryItem, ItemType} from "@Background/Modules/Inventory/_types";
import BadgeLevels, {type BadgeLevelMap, getBadgeKey} from "@Content/Modules/Community/BadgeLevels";
import RequestData from "@Content/Modules/Data/RequestData";
import SteamQueue from "@Content/Modules/Market/SteamQueue";
import type UserInterface from "@Content/Modules/User/UserInterface";
import HTML from "@Core/Html/Html";

/** When every page of badges was last loaded, and how many there were */
export interface LevelsLoad {
    at: number,
    pages: number
}

const getKey = (steamId: string) => `badge_levels_load_${steamId}`;

export function getLevelsLoad(steamId: string): LevelsLoad|null {
    try {
        return JSON.parse(localStorage.getItem(getKey(steamId)) ?? "null") as LevelsLoad|null;
    } catch {
        return null;
    }
}

export function forgetLevelsLoad(steamId: string): void {
    localStorage.removeItem(getKey(steamId));
}

/** Steam lists every badge the user made. Once all pages were loaded, the other ones are at level 0. */
export function addUnmade(levels: BadgeLevelMap, items: InventoryItem[], steamId: string): BadgeLevelMap {
    if (!getLevelsLoad(steamId)) {
        return levels;
    }
    const keys = items.flatMap(({appid, type, isFoil}) => type === ItemType.TradingCard ? getBadgeKey(appid, isFoil) : type === ItemType.BoosterPack ? getBadgeKey(appid, false) : []);
    return {...Object.fromEntries(keys.map(key => [key, {level: 0, changedAt: 0}])), ...levels};
}

/** Saves the levels and set sizes from every page of the user's badges, one request each */
export default async function loadBadgeLevels(
    user: UserInterface,
    signal: AbortSignal,
    onprogress: (page: number, pages: number) => void
): Promise<void> {
    let pages = 1;
    for (let page = 1; page <= pages; page++) {
        signal.throwIfAborted();
        onprogress(page, pages);

        const url = `${user.profileUrl}/badges/?p=${page}`;
        const dom = HTML.toDom(await SteamQueue.run(() => RequestData.getText(url), {signal}));
        if (!dom.querySelector(".badge_row")) {
            throw new Error("Not a badges page");
        }
        await BadgeLevels.saveFromBadgesPage(dom, user.steamId);

        if (page === 1) {
            const numbers = [...dom.querySelectorAll("a[href]")]
                .map(link => Number(link.getAttribute("href")!.match(/^(?:[^?]*\/badges\/?)?\?(?:.*&)?p=(\d+)/)?.[1] ?? 0));
            pages = Math.max(1, ...numbers);
        }
    }
    localStorage.setItem(getKey(user.steamId), JSON.stringify({at: Date.now(), pages} satisfies LevelsLoad));
}
