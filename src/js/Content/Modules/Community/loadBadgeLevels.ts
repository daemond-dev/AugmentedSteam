import {type InventoryItem, ItemType} from "@Background/Modules/Inventory/_types";
import BadgeLevels, {type BadgeLevelMap, getBadgeKey} from "@Content/Modules/Community/BadgeLevels";
import RequestData from "@Content/Modules/Data/RequestData";
import SteamQueue from "@Content/Modules/Market/SteamQueue";
import type UserInterface from "@Content/Modules/User/UserInterface";
import HTML from "@Core/Html/Html";

/** With level 0 for the badges that Steam's pages don't list, once all of them were loaded */
export function addUnmade(levels: BadgeLevelMap, items: InventoryItem[]): BadgeLevelMap {
    if (!BadgeLevels.isAllLoaded(levels)) {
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

        const url = `${user.profileUrl.replace(/\/$/, "")}/badges/?p=${page}`;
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
    await BadgeLevels.saveAllLoaded(user.steamId);
}
