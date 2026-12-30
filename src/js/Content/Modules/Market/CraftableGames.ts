import LocalStorage from "@Core/Storage/LocalStorage";

/** Games Steam lets the user craft booster packs for. Only its Booster Pack Creator page has them. */
export default class CraftableGames {

    static async save(steamId: string, appids: number[]): Promise<void> {
        await LocalStorage.set("craftable_games", {steamId, appids});
    }

    /** Null when that isn't known yet. The list can be outdated, so it's no reason to stop the user from trying. */
    static async includes(steamId: string, appid: number): Promise<boolean|null> {
        const saved = await LocalStorage.get("craftable_games");
        return saved?.steamId === steamId ? saved.appids.includes(appid) : null;
    }
}
