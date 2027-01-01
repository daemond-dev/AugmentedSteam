import {HTTPError} from "@Core/Errors/Errors";
import RequestData from "@Content/Modules/Data/RequestData";
import {withoutCardSuffix} from "@Content/Modules/Market/cardSuffix";
import SteamQueue from "@Content/Modules/Market/SteamQueue";
import LocalStorage from "@Core/Storage/LocalStorage";

const LockName = "as_card_sets";
const Minute = 60 * 1000;
const Day = 24 * 60 * Minute;
export const MinSize = 5;
export const MaxSize = 15;

/*
 * Steam sale events that have cards but no store page, trading forum or booster packs
 * https://github.com/JustArchiNET/ArchiSteamFarm/blob/1a1a11393d03682d5f1272510be0e80746b87071/ArchiSteamFarm/Steam/Cards/CardsFarmer.cs#L60
 */
export const SaleAppids: readonly number[] = [
    267420, 303700, 335590, 368020, 425280,
    480730, 566020, 639900, 762800, 876740,
    991980, 1195670, 1343890, 1465680, 1658760,
    1797760, 2021850, 2243720, 2459330, 2640280,
    2861690, 2861720, 3558920, 3558940, 4761370
];

/** Its cards could still be traded when this was added, so its badge page keeps the market links */
const WinterSale2026 = 5612210;

export interface TCardSet {
    size: number|null, // null when it couldn't be determined
    isCertain: boolean,
    expiry: number|null // null for sizes from a badge page, those are always right
}

interface TCardSearch {
    data: {
        eResult: number,
        total_count: number,
        results: Array<{strHash: string}>
    }
}

/** Number of cards in a game's set, needed to work out what its booster packs cost in gems */
export default class CardSets {

    private static async getSaved(appid: number): Promise<TCardSet|null> {
        const saved = (await LocalStorage.get("card_sets"))?.[appid];
        return saved && (saved.expiry === null || saved.expiry > Date.now()) ? saved : null;
    }

    private static async save(appid: number, set: TCardSet): Promise<void> {
        await navigator.locks.request(LockName, async () => {
            await LocalStorage.set("card_sets", {...await LocalStorage.get("card_sets"), [appid]: set});
        });
    }

    /** Badge pages show how many cards are in the whole set */
    static async saveFromBadges(sizes: Map<number, number>): Promise<void> {
        await navigator.locks.request(LockName, async () => {
            const sets = await LocalStorage.get("card_sets") ?? {};
            let hasChanged = false;

            for (const [appid, size] of sizes) {
                const saved = sets[appid];
                const isSaved = saved?.size === size && saved.expiry === null;

                if (size >= MinSize && size <= MaxSize && !isSaved) {
                    sets[appid] = {size, isCertain: true, expiry: null};
                    hasChanged = true;
                }
            }

            if (hasChanged) {
                await LocalStorage.set("card_sets", sets);
            }
        });
    }

    static async getSavedSizes(): Promise<Map<number, number>> {
        const sizes = new Map<number, number>();
        for (const [appid, {size, isCertain}] of Object.entries(await LocalStorage.get("card_sets") ?? {})) {
            if (size !== null && isCertain) {
                sizes.set(Number(appid), size);
            }
        }
        return sizes;
    }

    /** The list only has events that are over, newer ones are saved from the user's inventory */
    static async getSaleEvents(): Promise<Set<number>> {
        return new Set([...SaleAppids, WinterSale2026, ...await LocalStorage.get("sale_events") ?? []]);
    }

    static async isSaleEvent(appid: number): Promise<boolean> {
        return (await this.getSaleEvents()).has(appid);
    }

    /** @param marketHash An item of that game, counted even if it isn't for sale */
    static async get(appid: number, marketHash: string): Promise<TCardSet|null> {
        if (await this.isSaleEvent(appid)) {
            return null;
        }
        return await this.getSaved(appid)
            ?? await SteamQueue.run(() => this.load(appid, marketHash), {getSaved: () => this.getSaved(appid)});
    }

    private static async load(appid: number, marketHash: string): Promise<TCardSet> {
        let set: TCardSet;
        try {
            set = await this.request(appid, marketHash);
        } catch (e) {
            if (e instanceof HTTPError ? e.code === 429 : e instanceof TypeError) {
                throw e; // the queue takes care of too many requests, and without a connection Steam wasn't asked
            }
            console.error(e);
            // Don't ask again on every page. An outdated size is still better than none.
            const outdated = (await LocalStorage.get("card_sets"))?.[appid];
            set = {
                size: outdated?.size ?? null,
                isCertain: outdated?.isCertain ?? false,
                expiry: Date.now() + 30 * Minute
            };
        }
        await this.save(appid, set);
        return set;
    }

    private static async request(appid: number, marketHash: string): Promise<TCardSet> {
        const url = new URL("https://steamcommunity.com/market/actions");
        url.searchParams.set("q", "Search");
        url.searchParams.set("qp", JSON.stringify([{
            appid: 753,
            filters: {
                item_class: ["item_class_2"], // trading card
                Game: [`app_${appid}`]
            },
            accessoryFilters: {},
            sort: 4,
            direction: 2,
            start: 0
        }]));

        const {data} = await RequestData.getJson<TCardSearch>(url);
        if (data?.eResult !== 1) {
            throw new Error("Unsuccessful card search");
        }

        // Only cards that are for sale are found. A card is counted if either its normal or its foil version is.
        const hashes = data.results.map(({strHash}) => strHash);
        if (!marketHash.endsWith(" Booster Pack")) {
            hashes.push(marketHash);
        }
        const {size} = new Set(hashes.map(withoutCardSuffix));

        // The largest sets fill one page of 30 results exactly, normal and foil cards together
        if (data.total_count !== data.results.length || size < MinSize || size > MaxSize) {
            return {size: null, isCertain: false, expiry: Date.now() + 7 * Day};
        }

        const isCertain = data.total_count === size * 2;
        return {size, isCertain, expiry: Date.now() + (isCertain ? 30 : 7) * Day};
    }
}
