import type {InventoryItem} from "@Background/Modules/Inventory/_types";
import RequestData from "@Content/Modules/Data/RequestData";
import {getCardKey} from "@Content/Modules/Market/GemValues";
import RefusedError from "@Content/Modules/Market/RefusedError";
import SignedOutError from "@Content/Modules/Market/SignedOutError";
import SteamQueue, {BulkDelay} from "@Content/Modules/Market/SteamQueue";
import type UserInterface from "@Content/Modules/User/UserInterface";
import {HTTPError} from "@Core/Errors/Errors";
import LocalStorage from "@Core/Storage/LocalStorage";

const ContextId = "6";

/** Time between two of them, in milliseconds. Steam doesn't publish a limit for sales. */
export const SellDelay = 2000;
export const GemDelay = BulkDelay;

/** Selling and turning into gems, one copy per request. Nothing is ever sent twice, a lost reply doesn't mean it didn't work. */
export default class ItemActions {

    private static async post<T>(url: string, data: Record<string, string>, delay: number, signal: AbortSignal, beforeSending?: () => void): Promise<T> {
        return SteamQueue.run(async () => {
            beforeSending?.();
            const response = await RequestData.post(url, data);
            if (!response.ok) {
                const refused = response.status === 429 ? null : await RefusedError.fromResponse(response);
                throw refused ?? new HTTPError(response.status, `HTTP ${response.status} for ${url}`);
            }
            return response.json();
        }, {delay, signal});
    }

    private static getSessionId(user: UserInterface): string {
        if (!user.sessionId) {
            throw new SignedOutError();
        }
        return user.sessionId;
    }

    /**
     * @param price What the user receives, in hundredths
     * @param beforeSending Runs after waiting for its turn, nothing is sent when it throws
     * @returns Whether the listing has to be confirmed first
     */
    static async sell(
        user: UserInterface, assetId: string, price: number, signal: AbortSignal, beforeSending?: () => void
    ): Promise<boolean> {
        if (!Number.isInteger(price) || price <= 0) {
            throw new Error(`Invalid price ${price}`);
        }

        const result = await this.post<{success?: boolean, message?: string, requires_confirmation?: number}>(
            "https://steamcommunity.com/market/sellitem/",
            {
                sessionid: this.getSessionId(user),
                appid: "753",
                contextid: ContextId,
                assetid: assetId,
                amount: "1",
                price: String(price)
            },
            SellDelay,
            signal,
            beforeSending
        );
        if (!result?.success) {
            throw new RefusedError(result?.message ?? "Steam didn't give a reason.");
        }
        return Boolean(result.requires_confirmation);
    }

    private static getProfileUrl(user: UserInterface): string {
        return user.profileUrl.replace(/\/$/, "");
    }

    static async getSavedGemValues(): Promise<Record<string, number>> {
        return await LocalStorage.get("gem_values") ?? {};
    }

    /** A card's value is also kept for the other cards of its game with the same border, which give the same */
    private static async saveGemValue(item: InventoryItem, value: number|null): Promise<void> {
        const {hash} = item;
        const key = getCardKey(item);
        await navigator.locks.request("as_gem_values", async () => {
            const values = await this.getSavedGemValues();
            if (value === null ? hash in values : values[hash] !== value) {
                if (value === null) {
                    delete values[hash];
                } else {
                    values[hash] = value;
                }
                await LocalStorage.set("gem_values", values);
            }

            const cardGems = await LocalStorage.get("card_gems") ?? {};
            if (key !== null && (value === null ? key in cardGems : cardGems[key] !== value)) {
                if (value === null) {
                    delete cardGems[key];
                } else {
                    cardGems[key] = value;
                }
                await LocalStorage.set("card_gems", cardGems);
            }
        });
    }

    /** The same for every copy that has gems, so it's saved for good */
    static async loadGemValue(user: UserInterface, item: InventoryItem, signal: AbortSignal): Promise<number> {
        const url = new URL(`${this.getProfileUrl(user)}/ajaxgetgoovalue/`);
        url.searchParams.set("sessionid", this.getSessionId(user));
        url.searchParams.set("appid", String(item.gemAppid));
        url.searchParams.set("assetid", (item.assets.find(({hasGems}) => hasGems) ?? item.assets[0]!).id);
        url.searchParams.set("contextid", ContextId);

        const result = await SteamQueue.run(() => RequestData.getJson<{goo_value?: string|number}>(url), {delay: BulkDelay, signal});
        const value = Number(result?.goo_value);
        if (!Number.isInteger(value) || value < 0) {
            throw new Error("Unsuccessful gem value response");
        }
        await this.saveGemValue(item, value);
        return value;
    }

    /** @param value Steam refuses when the item isn't worth this many gems */
    static async turnIntoGems(user: UserInterface, item: InventoryItem, assetId: string, value: number, signal: AbortSignal): Promise<void> {
        try {
            const result = await this.post<{success?: number, message?: string}>(
                `${this.getProfileUrl(user)}/ajaxgrindintogoo/`,
                {
                    sessionid: this.getSessionId(user),
                    appid: String(item.gemAppid),
                    assetid: assetId,
                    contextid: ContextId,
                    goo_value_expected: String(value)
                },
                GemDelay,
                signal
            );
            // Steam's own page only looks at the status
            if (result?.success !== undefined && Number(result.success) !== 1) {
                throw new RefusedError(result.message ?? "Steam didn't give a reason.");
            }
        } catch (e) {
            if (e instanceof RefusedError) {
                await this.saveGemValue(item, null); // could be what's wrong
            }
            throw e;
        }
        // Steam only does it for the right number, so a value taken from another card is this one's own now
        await this.saveGemValue(item, value);
    }
}
