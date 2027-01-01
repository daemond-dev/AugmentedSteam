import type {TBuyOrder} from "@Content/Modules/Market/BuyOrders";
import {KeepAge} from "@Content/Modules/Market/age";
import LocalStorage from "@Core/Storage/LocalStorage";

const CommunityAppid = 753;
const Day = 24 * 60 * 60 * 1000;
const ListedAge = 3 * Day; // the items are only loaded when the user asks for it

interface Owner {
    steamId: string,
    name: string, // can be empty
    loadedAt: number // when it was last known to be there
}

/** A buy order of one of the user's accounts. It can be filled or cancelled since. */
export interface OwnOrder extends Owner, Pick<TBuyOrder, "price"|"quantity"|"currency"|"placedAt"> {}

/**
 * Whether a bid that was loaded then can be this order. The order was still there at most a day before that.
 * @param bid Without a time it was just loaded
 */
export function canBeBid({price, currency, loadedAt}: OwnOrder, bid: {amount: number, currency: string, loadedAt?: number}): boolean {
    return price === bid.amount && isInBids({currency, loadedAt}, bid);
}

/** The same for an order at any price, it's somewhere in the counts that came with the bid */
export function isInBids({currency, loadedAt}: Pick<OwnOrder, "currency"|"loadedAt">, bid: {currency: string, loadedAt?: number}): boolean {
    return currency === bid.currency && loadedAt > (bid.loadedAt ?? Date.now()) - Day;
}

/** What one of the user's accounts had for sale when its items were loaded */
export interface OwnListing extends Owner {
    copies: number
}

/**
 * What the user's accounts order and sell, by market hash, so that they don't compete.
 * Everything was saved while that account was signed in. Nothing is sent, so all of it comes with its age.
 */
export default class OwnAccounts {

    /** Only accounts that opened the Booster Pack Creator, and the one that's signed in. Others can be somebody else's. */
    static async getNames(steamId: string): Promise<Map<string, string>> {
        const saved = await LocalStorage.get("craftable_packs") ?? {};
        return new Map([[steamId, ""], ...Object.entries(saved).map(([id, {name}]): [string, string] => [id, name])]);
    }

    private static add<T>(map: Map<string, T[]>, hash: string, value: T): void {
        map.set(hash, [...map.get(hash) ?? [], value]);
    }

    /** Of Steam items, however long ago. Only to tell them from the bids of others, which are kept as long. See canBeBid. */
    static getAllOrders(steamId: string): Promise<Map<string, OwnOrder[]>> {
        return this.getOrders(steamId, KeepAge);
    }

    /** Of Steam items, less than a day old. The account that's signed in comes first. */
    static async getOrders(steamId: string, maxAge: number = Day): Promise<Map<string, OwnOrder[]>> {
        const current = await LocalStorage.get("buy_orders");
        const lists = {...await LocalStorage.get("buy_orders_others")};
        if (current?.loadedAt) {
            lists[current.steamId] = {orders: current.orders, loadedAt: current.loadedAt};
        }
        // Without a list since it signed in again, the one from before is the best there is
        const all = Object.entries(lists).sort(([a], [b]) => Number(b === steamId) - Number(a === steamId));
        const names = await this.getNames(steamId);

        const result: Map<string, OwnOrder[]> = new Map();
        for (const [id, list] of all) {
            const name = names.get(id);
            if (name === undefined) {
                continue;
            }
            for (const {appid, marketHash, price, quantity, currency, placedAt} of list.orders) {
                const loadedAt = Math.max(list.loadedAt, placedAt ?? 0); // it can be added to an older list
                if (appid === CommunityAppid && quantity > 0 && loadedAt > Date.now() - maxAge) {
                    this.add(result, marketHash, {steamId: id, name, loadedAt, price, quantity, currency, placedAt});
                }
            }
        }
        return result;
    }

    static async getListings(steamId: string): Promise<Map<string, OwnListing[]>> {
        const names = await this.getNames(steamId);
        const result: Map<string, OwnListing[]> = new Map();
        for (const [id, {items, loadedAt}] of Object.entries(await LocalStorage.get("listed_items") ?? {})) {
            const name = names.get(id);
            if (name === undefined || loadedAt <= Date.now() - ListedAge) {
                continue;
            }
            for (const [hash, copies] of Object.entries(items)) {
                this.add(result, hash, {steamId: id, name, loadedAt, copies});
            }
        }
        return result;
    }
}
