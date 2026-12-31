import {HTTPError} from "@Core/Errors/Errors";
import RequestData from "@Content/Modules/Data/RequestData";
import SteamQueue from "@Content/Modules/Market/SteamQueue";
import LocalStorage from "@Core/Storage/LocalStorage";

export const RetryDelay = 30 * 60 * 1000;

export interface TGemType {
    appid: number, // the game
    itemType: number,
    border: number // 1 for foil cards
}

/** Market hashes are always in English */
export function isFoilHash(marketHash: string): boolean {
    return / \((?:Foil|Foil Trading Card)\)$/.test(marketHash);
}

/** Gems an item turns into, for items the user doesn't have. All cards of a game with the same border give the same. */
export default class GemTypeValues {

    private static async getSaved(key: string): Promise<{value: number|null}|null> {
        const saved = (await LocalStorage.get("gem_type_values"))?.[key];
        return saved && (saved.expiry === null || saved.expiry > Date.now()) ? saved : null;
    }

    /**
     * Gems of a foil card by game, as far as they're known. Sends nothing.
     * Only cards have a border of 1. A value with a border of 0 can also be of a background or an emoticon.
     */
    static async getFoils(): Promise<Map<number, number>> {
        const result: Map<number, number> = new Map();
        // By item: the user's own ones from before values were kept by game, and those from the list of items to buy for gems.
        // A 0 can be about that one item only.
        for (const values of [await LocalStorage.get("item_gems"), await LocalStorage.get("gem_values")]) {
            for (const [hash, value] of Object.entries(values ?? {})) {
                const appid = parseInt(hash);
                if (appid && value > 0 && isFoilHash(hash)) {
                    result.set(appid, value);
                }
            }
        }
        for (const [key, {value}] of Object.entries(await LocalStorage.get("gem_type_values") ?? {})) {
            const appid = Number(key.match(/^(\d+)\/\d+\/1$/)?.[1]);
            if (appid && value !== null) {
                result.set(appid, value);
            }
        }
        // Asked for a card the user has
        for (const [key, value] of Object.entries(await LocalStorage.get("card_gems") ?? {})) {
            const appid = Number(key.match(/^(\d+)\/1$/)?.[1]);
            if (appid) {
                result.set(appid, value);
            }
        }
        return result;
    }

    /**
     * null when Steam didn't say, it's asked again after a while
     * @param options.throwFailed For a failed request too, which isn't saved then
     */
    static async get(
        type: TGemType,
        {throwFailed = false, ...options}: {throwFailed?: boolean, delay?: number, signal?: AbortSignal} = {}
    ): Promise<number|null> {
        const key = `${type.appid}/${type.itemType}/${type.border}`;
        const saved = await this.getSaved(key)
            ?? await SteamQueue.run(() => this.load(type, key, throwFailed), {...options, getSaved: () => this.getSaved(key)});
        return saved.value;
    }

    private static async load({appid, itemType, border}: TGemType, key: string, throwFailed: boolean): Promise<{value: number|null}> {
        const url = new URL("https://steamcommunity.com/auction/ajaxgetgoovalueforitemtype/");
        url.searchParams.set("appid", String(appid));
        url.searchParams.set("item_type", String(itemType));
        url.searchParams.set("border_color", String(border));

        let value: number|null = null;
        try {
            const result = await RequestData.getJson<{success?: number, goo_value?: string|number}>(url);
            const gems = Number(result?.goo_value ?? NaN);
            if (result?.success !== 1 || !Number.isInteger(gems) || gems < 0) {
                throw new Error("Unsuccessful gem value response");
            }
            value = gems;
        } catch (e) {
            if (e instanceof HTTPError ? e.code === 429 : e instanceof TypeError) {
                throw e; // the queue takes care of too many requests, and without a connection Steam wasn't asked
            }
            if (throwFailed && (e instanceof HTTPError || e instanceof SyntaxError)) {
                throw e;
            }
            console.error(e);
        }

        // Runs in the queue, no other tab saves one at the same time
        await LocalStorage.set("gem_type_values", {
            ...await LocalStorage.get("gem_type_values"),
            [key]: {value, expiry: value === null ? Date.now() + RetryDelay : null}
        });
        return {value};
    }
}
