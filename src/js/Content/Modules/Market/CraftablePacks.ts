import type {Pack, PackAccount} from "@Content/Features/Community/BoosterCreator/packList";
import LocalStorage from "@Core/Storage/LocalStorage";

const LockName = "as_craftable_packs";
const Day = 24 * 60 * 60 * 1000;

export interface CraftAccount {
    steamId: string,
    name: string,
    packs: Array<Pick<Pack, "appid"|"name"|"gems"|"availableAt">>
}

/** The name on Steam's own page, empty when the page doesn't have it */
export function getAccountName(root: ParentNode = document): string {
    const name = root.querySelector("#account_pulldown")?.textContent?.trim();
    if (name) {
        return name;
    }
    // The menu on phones. Its links are the picture, the name and "View profile" outside of this block.
    const links = [...root.querySelectorAll(".responsive_menu_user_persona .persona a")];
    return links.map(link => link.textContent?.trim() ?? "").filter(text => text).pop() ?? "";
}

export function getAccountLabel({steamId, name}: Pick<PackAccount, "steamId"|"name">): string {
    return name || `Account ending in ${steamId.slice(-4)}`;
}

/** Booster packs Steam lets each account craft. Only its Booster Pack Creator page has them, so it's from the last visit there. */
export default class CraftablePacks {

    /** @returns the name it's saved with, an older one when the page didn't have it */
    static async save(steamId: string, name: string, packs: Pack[]): Promise<string> {
        return navigator.locks.request(LockName, async () => {
            const saved = await LocalStorage.get("craftable_packs");
            const known = name || saved?.[steamId]?.name || "";
            await LocalStorage.set("craftable_packs", {
                ...saved,
                [steamId]: {
                    name: known,
                    savedAt: Date.now(),
                    packs: packs.map(({appid, name, gems, availableAt}) => ({appid, name, gems, availableAt}))
                }
            });
            await LocalStorage.remove("craftable_games"); // the older version, only of one account
            return known;
        });
    }

    /** Of the accounts that were used in this browser before */
    static async getOthers(steamId: string): Promise<CraftAccount[]> {
        const now = Date.now();
        return Object.entries(await LocalStorage.get("craftable_packs") ?? {})
            .filter(([id, {packs}]) => id !== steamId && packs.length > 0)
            .map(([id, {name, savedAt, packs}]) => ({
                steamId: id,
                name,
                // A pack can be crafted again after a day
                packs: savedAt > now - Day ? packs : packs.map(pack => ({...pack, availableAt: null}))
            }));
    }

    /** Null when that isn't known yet. The list can be outdated, so it's no reason to stop the user from trying. */
    static async includes(steamId: string, appid: number): Promise<boolean|null> {
        const packs = (await LocalStorage.get("craftable_packs"))?.[steamId]?.packs;
        if (packs) {
            return packs.some(pack => pack.appid === appid);
        }
        const older = await LocalStorage.get("craftable_games");
        return older?.steamId === steamId ? older.appids.includes(appid) : null;
    }
}
