import type {TBuyOrder} from "@Content/Modules/Market/BuyOrders";
import LocalStorage from "@Core/Storage/LocalStorage";

const CommunityAppid = 753;
const Day = 24 * 60 * 60 * 1000;
const ListedAge = 3 * Day; // the items are only loaded when the user asks for it

interface Owner {
    steamId: string,
    name: string, // can be empty
    loadedAt: number
}

/** A buy order of one of the user's accounts. It can be filled or cancelled since. */
export interface OwnOrder extends Owner, Pick<TBuyOrder, "price"|"quantity"|"currency"> {}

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
    private static async getNames(steamId: string): Promise<Map<string, string>> {
        const saved = await LocalStorage.get("craftable_packs") ?? {};
        return new Map([[steamId, ""], ...Object.entries(saved).map(([id, {name}]): [string, string] => [id, name])]);
    }

    private static add<T>(map: Map<string, T[]>, hash: string, value: T): void {
        map.set(hash, [...map.get(hash) ?? [], value]);
    }

    /** Of Steam items, less than a day old. The account that's signed in comes first. */
    static async getOrders(steamId: string): Promise<Map<string, OwnOrder[]>> {
        const current = await LocalStorage.get("buy_orders");
        const lists = {...await LocalStorage.get("buy_orders_others")};
        delete lists[steamId]; // from before it signed in again
        const names = await this.getNames(steamId);
        const all = [
            ...current?.loadedAt ? [{steamId: current.steamId, orders: current.orders, loadedAt: current.loadedAt}] : [],
            ...Object.entries(lists)
                .filter(([id]) => id !== current?.steamId)
                .map(([id, list]) => ({steamId: id, ...list}))
        ];

        const result: Map<string, OwnOrder[]> = new Map();
        for (const {steamId: id, orders, loadedAt} of all) {
            const name = names.get(id);
            if (name === undefined || loadedAt <= Date.now() - Day) {
                continue;
            }
            for (const {appid, marketHash, price, quantity, currency} of orders) {
                if (appid === CommunityAppid && quantity > 0) {
                    this.add(result, marketHash, {steamId: id, name, loadedAt, price, quantity, currency});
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
