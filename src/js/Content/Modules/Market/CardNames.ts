import LocalStorage from "@Core/Storage/LocalStorage";

/**
 * Market hashes of normal cards, by game. A buy order doesn't say what type its item is, and a background can have a name like a card.
 * Filled from the card searches other features make, this sends nothing. Cards don't change, so they're kept for good.
 */
export default class CardNames {

    static async getSaved(): Promise<Record<string, string[]>> {
        const names = {...await LocalStorage.get("card_names")};
        // Searches from before the names were saved
        for (const [appid, {cards}] of Object.entries(await LocalStorage.get("card_values") ?? {})) {
            if (cards) {
                names[appid] = Array.from(new Set([...names[appid] ?? [], ...cards.map(({hash}) => hash)]));
            }
        }
        return names;
    }

    /** @param games Also the ones without a card for sale, so that they aren't searched for again */
    static async add(games: Map<number, string[]>): Promise<void> {
        await navigator.locks.request("as_card_names", async () => {
            const names = await LocalStorage.get("card_names") ?? {};
            let hasChanged = false;
            for (const [appid, hashes] of games) {
                const known = names[appid];
                const all = Array.from(new Set([...known ?? [], ...hashes]));
                if (!known || all.length > known.length) {
                    names[appid] = all;
                    hasChanged = true;
                }
            }
            if (hasChanged) {
                await LocalStorage.set("card_names", names);
            }
        });
    }
}
