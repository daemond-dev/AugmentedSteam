import type {BadgeCostsLoad} from "@Content/Features/Community/Badges/badgeListState";
import CardValues from "@Content/Modules/Market/CardValues";
import LocalStorage from "@Core/Storage/LocalStorage";

type Times = Required<Pick<BadgeCostsLoad, "oldest"|"newest"|"staleAt">>;

/** For a load of the last costs that were missing in a list with every unfinished badge */
export interface AllCosts {
    list: Pick<BadgeCostsLoad, "sort"|"page"|"pages">,
    known: Times|null // of the badges that had theirs before, null when none did
}

export async function saveAllCosts(steamId: string, costs: BadgeCostsLoad): Promise<void> {
    await LocalStorage.set("badge_costs", {...await LocalStorage.get("badge_costs"), [steamId]: costs});
}

/** The list can't do it when the load ended on another page. Nothing is saved while one of the games has no costs. */
export async function recordAllCosts(steamId: string, {list, known}: AllCosts, appids: number[]): Promise<void> {
    const prices = await CardValues.getKept();
    const loaded = appids.map(appid => prices.get(appid));
    if (loaded.every(game => game !== undefined)) {
        await saveAllCosts(steamId, {
            oldest: Math.min(known?.oldest ?? Infinity, ...loaded.map(({loadedAt}) => loadedAt)),
            newest: Math.max(known?.newest ?? 0, ...loaded.map(({loadedAt}) => loadedAt)),
            staleAt: Math.min(known?.staleAt ?? Infinity, ...loaded.map(({staleAt}) => staleAt)),
            ...list
        });
    }
}
