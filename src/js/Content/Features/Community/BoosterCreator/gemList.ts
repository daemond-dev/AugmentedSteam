import type {Pack} from "@Content/Features/Community/BoosterCreator/packList";
import type {GemItem} from "@Content/Modules/Market/GemItems";
import type {TMarketBid} from "@Content/Modules/Market/MarketBids";
import {CardsPerBooster} from "@Content/Modules/Market/GemCosts";
import {getReceived} from "@Content/Modules/Market/profit";
import WalletFees from "@Content/Modules/Market/WalletFees";

const GemsPerSack = 1000;
export const UsualMaxGems = 100; // for games whose items weren't checked yet

export interface GemRow {
    appid: number,
    name: string,
    hash: string|null,
    price: number, // this and the ones below are in hundredths
    forSale: number|null,
    gems: number|null, // of this item, or of another one of the game while it's unchecked
    perSack: number|null, // what 1,000 gems cost this way
    saved: number|null, // compared to buying a sack
    sackProfit: number|null, // from selling the gems as a sack
    isCheaper: boolean,
    status: "checked"|"unchecked"|"unpriced"|"none"|"too-few"
}

const Order: Record<GemRow["status"], number> = {
    "checked": 0,
    "unchecked": 1,
    "unpriced": 2,
    "none": 3,
    "too-few": 4
};

/**
 * What a foil card is expected to give at most, for games where it isn't known: a third of the gems its booster pack costs.
 * Only used to leave out cards that cost more. The numbers in the list come from Steam.
 */
export function getUsualFoilGems(packGems: number): number {
    return Math.ceil(packGems / CardsPerBooster);
}

/** The most that number of gems is worth paying for */
export function getMaxPrice(gems: number, sack: TMarketBid): number {
    return Math.floor(gems * sack.lowestListing / GemsPerSack);
}

/** Cheapest gems first */
export default function getGemRows(
    packs: Pack[],
    {items, gems, gameGems, sack}: {
        items: Map<number, GemItem>,
        gems: Record<string, number>,
        gameGems: Record<string, number>, // of items that say what the others of their game give, also by market hash
        sack: TMarketBid|null
    }
): GemRow[] {
    // An item that can't be turned into gems says nothing about the others of its game
    const byGame: Map<number, number> = new Map();
    for (const [hash, value] of Object.entries(gameGems)) {
        const appid = parseInt(hash);
        byGame.set(appid, Math.max(byGame.get(appid) ?? 0, value));
    }

    return packs.map(({appid, name}): GemRow => {
        const known = byGame.get(appid) || null;
        const row: GemRow = {
            appid, name, hash: null, price: 0, forSale: null, gems: known,
            perSack: null, saved: null, sackProfit: null, isCheaper: false, status: "unpriced"
        };
        if (known !== null && sack && getMaxPrice(known, sack) < WalletFees.lowestPrice) {
            row.status = "too-few";
            return row;
        }

        const item = items.get(appid);
        if (!item || !sack || sack.lowestListing <= 0) {
            return row;
        }
        if (item.hash === null) {
            row.status = "none";
            return row;
        }

        Object.assign(row, item);
        const exact = gems[item.hash];
        if (exact === undefined) {
            // Another item of the game says this one costs too much
            row.status = known !== null && item.price > getMaxPrice(known, sack) ? "none" : "unchecked";
            row.hash = row.status === "none" ? null : row.hash;
            return row;
        }
        row.status = "checked";
        row.gems = exact;
        if (exact > 0) {
            row.perSack = Math.round(item.price / exact * GemsPerSack); // rounded first, so that the columns add up
            row.saved = sack.lowestListing - row.perSack;
            row.sackProfit = getReceived(sack.lowestListing) - row.perSack;
            row.isCheaper = row.saved > 0;
        }
        return row;
    }).sort((a, b) => Order[a.status] - Order[b.status]
        || (a.perSack ?? Infinity) - (b.perSack ?? Infinity) || a.price - b.price || a.name.localeCompare(b.name));
}
