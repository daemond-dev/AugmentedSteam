import LocalStorage from "@Core/Storage/LocalStorage";

const Day = 24 * 60 * 60 * 1000;
const MaxAge = 7 * Day; // of the open ones, closed markets don't come back

/**
 * Games whose cards and booster packs can or can't be bought and sold. Steam closes the market for all of a game's
 * items at once, so one item answers it for the game. Filled from what other features load, this sends nothing.
 * Closed ones are kept for good, unless something of the game is seen for sale.
 */
export default class GameMarkets {

    /** By app id, true when they can be sold. Games that aren't in it are unknown. */
    static async getSaved(): Promise<Map<number, boolean>> {
        const now = Date.now();
        const result: Map<number, boolean> = new Map();

        // Packs that were checked before games were saved
        for (const [key, {data, expiry}] of Object.entries(await LocalStorage.get("market_status") ?? {})) {
            const appid = Number(key.match(/^753\/(\d+)-/)?.[1]);
            if (appid && (!data || expiry > now)) {
                result.set(appid, data || result.get(appid) === true);
            }
        }
        for (const [appid, {data, expiry}] of Object.entries(await LocalStorage.get("game_markets") ?? {})) {
            if (!data || expiry > now) {
                result.set(Number(appid), data);
            }
        }
        return result;
    }

    static async save(appids: Iterable<number>, isOpen: boolean): Promise<void> {
        const games = new Set(appids);
        if (games.size === 0) {
            return;
        }
        await navigator.locks.request("as_game_markets", async () => {
            const now = Date.now();
            const saved = Object.fromEntries(
                Object.entries(await LocalStorage.get("game_markets") ?? {}).filter(([, {data, expiry}]) => !data || expiry > now)
            );
            const reopened = new Set(isOpen ? Array.from(games).filter(appid => saved[appid]?.data === false) : []);
            for (const appid of games) {
                saved[appid] = {data: isOpen, expiry: now + MaxAge};
            }
            await LocalStorage.set("game_markets", saved);

            if (reopened.size > 0) { // or it's closed again once the open one expires
                await LocalStorage.set("market_status", Object.fromEntries(
                    Object.entries(await LocalStorage.get("market_status") ?? {})
                        .filter(([key, {data}]) => data || !reopened.has(Number(key.match(/^753\/(\d+)-/)?.[1])))
                ));
            }
        });
    }
}
