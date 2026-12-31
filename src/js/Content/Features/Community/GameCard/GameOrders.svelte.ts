import BuyOrders, {type TBuyOrder} from "@Content/Modules/Market/BuyOrders";
import {RateLimitError} from "@Content/Modules/Market/SteamQueue";

const CommunityAppid = 753;
const PackSuffix = " Booster Pack";

/** The user's active buy orders for one game's cards and booster packs */
export default class GameOrders {

    error: string|null = $state(null);
    loading: boolean = $state(false);
    #orders: TBuyOrder[] = $state.raw([]);
    #isLoaded: boolean = false;

    readonly #steamId: string;
    readonly #appid: number;

    constructor(steamId: string, appid: number) {
        this.#steamId = steamId;
        this.#appid = appid;
    }

    async load(): Promise<void> {
        this.loading = true;
        this.error = null;
        try {
            this.#set(await BuyOrders.getSavedOrFetch(this.#steamId));
            this.#isLoaded = true;
        } catch (e) {
            console.error(e);
            this.error = e instanceof RateLimitError
                ? e.message
                : "Wait a minute, then try again.";
        }
        this.loading = false;
    }

    /** What changed in other tabs. Sends nothing. */
    async refresh(): Promise<void> {
        // After a failed load an old list would look like the current one
        const saved = this.#isLoaded ? await BuyOrders.getLatest(this.#steamId) : await BuyOrders.getSaved(this.#steamId);
        if (saved) {
            this.#set(saved);
            this.#isLoaded = true;
            this.error = null;
        }
    }

    #set(orders: TBuyOrder[]): void {
        this.#orders = orders.filter(({appid, marketHash}) =>
            appid === CommunityAppid && marketHash.startsWith(`${this.#appid}-`)
        );
    }

    get pack(): TBuyOrder|null {
        return this.#orders.find(({marketHash}) => marketHash.endsWith(PackSuffix)) ?? null;
    }

    has(marketHash: string): boolean {
        return this.#orders.some(order => order.marketHash === marketHash);
    }

    /** By name when the card isn't for sale, only listings give the exact market hash */
    getCard(marketHash: string|null, name: string, isFoil: boolean): TBuyOrder|null {
        return this.#orders.find(order => {
            if (marketHash) {
                return order.marketHash === marketHash;
            }
            const suffix = order.marketHash.match(/ \((?:Trading Card|Foil|Foil Trading Card)\)$/)?.[0] ?? "";
            return suffix.includes("Foil") === isFoil
                && [order.marketHash, order.marketHash.slice(0, order.marketHash.length - suffix.length)].includes(`${this.#appid}-${name}`);
        }) ?? null;
    }
}
