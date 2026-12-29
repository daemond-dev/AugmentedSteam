import RequestData from "@Content/Modules/Data/RequestData";
import SteamQueue from "@Content/Modules/Market/SteamQueue";
import CardSets from "@Content/Modules/Market/CardSets";
import BadgeLevels from "@Content/Modules/Community/BadgeLevels";
import type UserInterface from "@Content/Modules/User/UserInterface";
import HTML from "@Core/Html/Html";
import LocalStorage from "@Core/Storage/LocalStorage";

const SavedFor = 30 * 24 * 60 * 60 * 1000;

/** Names of the cards the user doesn't have, read from the game's badge page */
export default class MissingCards {

    /** @param owned Hashes of the cards the user has, saved names are only used while these stay the same */
    static async getSaved(steamId: string, appid: number, owned: string): Promise<string[]|null> {
        const saved = (await LocalStorage.get("missing_cards"))?.[appid];
        return saved && saved.steamId === steamId && saved.owned === owned && saved.expiry > Date.now()
            ? saved.names
            : null;
    }

    static async get(user: UserInterface, appid: number, owned: string): Promise<string[]> {
        const getSaved = () => this.getSaved(user.steamId, appid, owned);
        return await getSaved()
            ?? await SteamQueue.run(() => this.load(user, appid, owned), {getSaved});
    }

    private static async load(user: UserInterface, appid: number, owned: string): Promise<string[]> {
        const url = `${user.profileUrl.replace(/\/$/, "")}/gamecards/${appid}/`;
        const dom = HTML.toDom(await RequestData.getText(url));

        const cards = [...dom.querySelectorAll(".badge_card_set_card")];
        if (cards.length === 0) {
            throw new Error(`No cards on the badge page of ${appid}`);
        }

        const names = cards
            .filter(card => card.classList.contains("unowned"))
            .map(card => (card.querySelector(".badge_card_set_text")?.textContent ?? "").replace(/^\s*\(\d+\)/, "").trim());

        await CardSets.saveFromBadges(new Map([[appid, cards.length]]));
        await BadgeLevels.saveFromGamePage(dom, user.steamId, appid, false);
        await LocalStorage.set("missing_cards", {
            ...await LocalStorage.get("missing_cards"),
            [appid]: {steamId: user.steamId, owned, names, expiry: Date.now() + SavedFor}
        });
        return names;
    }
}
