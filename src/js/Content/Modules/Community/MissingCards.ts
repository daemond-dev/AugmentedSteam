import RequestData from "@Content/Modules/Data/RequestData";
import SteamQueue from "@Content/Modules/Market/SteamQueue";
import CardSets from "@Content/Modules/Market/CardSets";
import BadgeLevels from "@Content/Modules/Community/BadgeLevels";
import type UserInterface from "@Content/Modules/User/UserInterface";
import HTML from "@Core/Html/Html";
import LocalStorage from "@Core/Storage/LocalStorage";

const SavedFor = 30 * 24 * 60 * 60 * 1000;

interface SavedNames {
    owned: string,
    names: string[],
    expiry: number
}

export interface TMissingCards {
    names: string[],
    isOutdated: boolean // the user's cards changed since their items were loaded
}

/** Every card counts as owned once the badge is at its highest level, only the quantity is right then */
export function isMissing(card: Element): boolean {
    return card.classList.contains("unowned")
        || /\(0\)/.test(card.querySelector(".badge_card_set_text_qty")?.textContent ?? "");
}

/** The number of copies comes before it. A name can have a number in parentheses too. */
export function getCardName(card: Element): string {
    return (card.querySelector(".badge_card_set_text")?.textContent ?? "")
        .replace(/&amp;/g, "&")
        .replace(/^\s*\(\d+\)/, "")
        .trim();
}

/** Names of the cards the user doesn't have, read from the game's badge page */
export default class MissingCards {

    /** By Steam ID and app id. An older version saved one account for each game. */
    private static async getAll(): Promise<Record<string, Record<string, SavedNames>>> {
        const result: Record<string, Record<string, SavedNames>> = {};
        for (const [key, value] of Object.entries(await LocalStorage.get("missing_cards") ?? {})) {
            if (typeof value.steamId === "string") {
                const {steamId, ...names} = value as unknown as SavedNames & {steamId: string};
                result[steamId] = {[key]: names, ...result[steamId]};
            } else {
                result[key] = {...result[key], ...value};
            }
        }
        return result;
    }

    private static async save(steamId: string, appid: number, names: SavedNames): Promise<void> {
        await navigator.locks.request("as_missing_cards", async () => {
            const now = Date.now();
            const all = await this.getAll();
            all[steamId] = {...all[steamId], [appid]: names};
            await LocalStorage.set("missing_cards", Object.fromEntries(Object.entries(all)
                .map(([id, games]) => [id, Object.fromEntries(Object.entries(games).filter(([, {expiry}]) => expiry > now))] as const)
                .filter(([, games]) => Object.keys(games).length > 0)));
        });
    }

    /** @param owned Hashes of the cards the user has, saved names are only used while these stay the same */
    static async getSaved(steamId: string, appid: number, owned: string[]): Promise<TMissingCards|null> {
        const saved = (await this.getAll())[steamId]?.[appid];
        return saved && saved.owned === owned.join("|") && saved.expiry > Date.now()
            ? {names: saved.names, isOutdated: false}
            : null;
    }

    static async get(user: UserInterface, appid: number, owned: string[]): Promise<TMissingCards> {
        const getSaved = () => this.getSaved(user.steamId, appid, owned);
        return await getSaved()
            ?? await SteamQueue.run(() => this.load(user, appid, owned), {getSaved});
    }

    private static async load(user: UserInterface, appid: number, owned: string[]): Promise<TMissingCards> {
        const url = `${user.profileUrl.replace(/\/$/, "")}/gamecards/${appid}/`;
        const dom = HTML.toDom(await RequestData.getText(url));

        const cards = [...dom.querySelectorAll(".badge_card_set_card")];
        if (cards.length === 0) {
            throw new Error(`No cards on the badge page of ${appid}`);
        }

        const names = cards
            .filter(isMissing)
            .map(getCardName);

        await CardSets.saveFromBadges(new Map([[appid, cards.length]]));
        await BadgeLevels.saveFromGamePage(dom, user.steamId, appid, false);

        const isOutdated = cards.length - names.length !== owned.length;
        if (!isOutdated) {
            await this.save(user.steamId, appid, {owned: owned.join("|"), names, expiry: Date.now() + SavedFor});
        }
        return {names, isOutdated};
    }
}
