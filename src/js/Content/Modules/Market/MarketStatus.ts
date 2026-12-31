import GameMarkets from "@Content/Modules/Market/GameMarkets";
import RequestData from "@Content/Modules/Data/RequestData";
import MarketBids, {ItemNotFoundError} from "@Content/Modules/Market/MarketBids";
import SteamQueue from "@Content/Modules/Market/SteamQueue";
import LocalStorage from "@Core/Storage/LocalStorage";

const CommunityAppid = 753;
const Day = 24 * 60 * 60 * 1000;
const MaxAge = Day; // of the open ones, closed ones are kept for good

/**
 * Whether an item can still be bought and sold. Steam keeps the old bids of items that can't, so a bid doesn't say it.
 * Only worth a request for items without listings, anything that's for sale can be sold.
 */
export default class MarketStatus {

    private static getKey(appid: number, marketHash: string): string {
        return `${appid}/${marketHash}`;
    }

    /** By market hash, true when it can be sold */
    static async getAllSaved(appid: number): Promise<Record<string, boolean>> {
        const now = Date.now();
        const result: Record<string, boolean> = {};
        for (const [key, {data, expiry}] of Object.entries(await LocalStorage.get("market_status") ?? {})) {
            if (key.startsWith(`${appid}/`) && (!data || expiry > now)) {
                result[key.slice(`${appid}/`.length)] = data;
            }
        }
        return result;
    }

    private static async save(appid: number, marketHash: string, isOpen: boolean): Promise<void> {
        const now = Date.now();
        const saved = Object.fromEntries(
            Object.entries(await LocalStorage.get("market_status") ?? {}).filter(([, {data, expiry}]) => !data || expiry > now)
        );
        saved[this.getKey(appid, marketHash)] = {data: isOpen, expiry: now + MaxAge};
        await LocalStorage.set("market_status", saved);

        const game = parseInt(marketHash);
        if (appid === CommunityAppid && game) {
            await GameMarkets.save([game], isOpen);
        }
    }

    /** Throws ItemNotFoundError when Steam doesn't know the name, which is saved too */
    static async getSavedOrFetch(
        appid: number,
        marketHash: string,
        options: {delay?: number, signal?: AbortSignal} = {}
    ): Promise<boolean> {
        const {isOpen} = await SteamQueue.run(
            async () => ({isOpen: await this.request(appid, marketHash)}),
            {
                ...options,
                getSaved: async () => {
                    const isOpen = (await this.getAllSaved(appid))[marketHash];
                    if (isOpen !== undefined) {
                        return {isOpen};
                    }
                    if (appid === CommunityAppid && (await GameMarkets.getSaved()).get(parseInt(marketHash)) === false) {
                        return {isOpen: false};
                    }
                    if ((await MarketBids.getAllMissing(appid)).has(marketHash)) {
                        throw new ItemNotFoundError(marketHash);
                    }
                    return null;
                }
            }
        );
        return isOpen;
    }

    private static async request(appid: number, marketHash: string): Promise<boolean> {
        const url = new URL("https://steamcommunity.com/market/actions");
        url.searchParams.set("q", "QueryDescription");
        url.searchParams.set("qp", JSON.stringify([appid, marketHash]));

        const {data} = await RequestData.getJson<{data: {marketable?: boolean}|null}>(url);
        if (!data) {
            await MarketBids.saveMissing(appid, marketHash);
            throw new ItemNotFoundError(marketHash);
        }
        if (typeof data.marketable !== "boolean") {
            throw new Error("The description doesn't say if the item can be sold");
        }
        await this.save(appid, marketHash, data.marketable);
        return data.marketable;
    }
}
