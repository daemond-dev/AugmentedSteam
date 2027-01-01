import type {Pack, PackAccount} from "@Content/Features/Community/BoosterCreator/packList";
import parseReadyTime from "@Content/Modules/Market/readyTime";
import LocalStorage from "@Core/Storage/LocalStorage";

const LockName = "as_craftable_packs";
const Day = 24 * 60 * 60 * 1000;

export interface CraftAccount {
    steamId: string,
    name: string,
    savedAt: number, // when it last had the page open, or made a pack there
    gems: GemBalance|null, // null when an older version saved it
    packs: Array<Pick<Pack, "appid"|"name"|"gems"|"availableAt"|"readyAt">>
}

/** As Steam's own form counts them */
export interface GemBalance {
    tradable: number,
    untradable: number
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

    /**
     * @returns the name it's saved with, an older one when the page didn't have it, and the packs with the time they can be crafted again
     */
    static async save(steamId: string, name: string, packs: Pack[], gems: GemBalance|null): Promise<{name: string, packs: Pack[]}> {
        return navigator.locks.request(LockName, async () => {
            const saved = await LocalStorage.get("craftable_packs");
            const before = saved?.[steamId];
            const known = name || before?.name || "";
            const now = Date.now();
            const older = new Map(before?.packs.map(pack => [pack.appid, pack]));
            const current = packs.map((pack): Pack => ({...pack, readyAt: this.getReadyTime(pack, older.get(pack.appid), now)}));
            await LocalStorage.set("craftable_packs", {
                ...saved,
                [steamId]: {
                    name: known,
                    savedAt: now,
                    ...gems ? {gems} : {},
                    packs: current.map(({appid, name, gems, availableAt, readyAt}) => ({appid, name, gems, availableAt, readyAt}))
                }
            });
            await LocalStorage.remove("craftable_games"); // the older version, only of one account
            return {name: known, packs: current};
        });
    }

    /**
     * A past time stays for a pack that wasn't crafted again since. One that can't be read is a day after the pack was first seen without it.
     * A page that stays open keeps its text when the time has passed, which can't be read anymore either.
     */
    private static getReadyTime({availableAt}: Pack, before: Pick<Pack, "availableAt"|"readyAt">|undefined, now: number): number|null {
        const older = before?.readyAt ?? null;
        if (availableAt === null) {
            return older !== null && older <= now ? older : null;
        }
        return parseReadyTime(availableAt, now)
            ?? (older !== null && (before?.availableAt === availableAt || (availableAt === "" && older > now)) ? older : now + Day);
    }

    /** Of the accounts that were used in this browser before. Whether a pack can be crafted by now is up to mergePacks. */
    static async getOthers(steamId: string): Promise<CraftAccount[]> {
        return Object.entries(await LocalStorage.get("craftable_packs") ?? {})
            .filter(([id, {packs}]) => id !== steamId && packs.length > 0)
            .map(([id, {name, savedAt, gems, packs}]) => ({
                steamId: id,
                name,
                savedAt,
                gems: gems ?? null,
                // An older version only saved Steam's text
                packs: packs.map(pack => pack.availableAt !== null && !pack.readyAt
                    ? {...pack, readyAt: parseReadyTime(pack.availableAt, savedAt) ?? savedAt + Day}
                    : pack)
            }));
    }

    /** The user's other accounts that can craft the pack of this game, and when if one has to wait */
    static async getOtherCrafters(steamId: string, appid: number): Promise<Array<{label: string, readyAt: number|null}>> {
        const now = Date.now();
        return (await this.getOthers(steamId)).flatMap(account => account.packs
            .filter(pack => pack.appid === appid)
            .map(({availableAt, readyAt}) => ({
                label: getAccountLabel(account),
                readyAt: availableAt !== null && readyAt && readyAt > now ? readyAt : null
            })));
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
