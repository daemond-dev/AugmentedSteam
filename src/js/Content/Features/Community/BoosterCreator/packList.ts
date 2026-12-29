import type {TMarketBid} from "@Content/Modules/Market/MarketBids";
import {getGemsCost, getPackProfit, getReceived} from "@Content/Modules/Market/profit";

export interface Pack {
    appid: number,
    name: string,
    gems: number,
    availableAt: string|null // when it was crafted in the last 24 hours
}

export interface PackRow extends Pack {
    hash: string,
    cost: number|null, // this and the ones below are in hundredths
    received: number|null, // from the highest bid
    profit: number|null,
    potential: number, // profit if the highest bid was as high as the lowest listing, it can't be higher
    status: "unknown"|"unchecked"|"checked"|"no-bids"|"no-profit"|"no-listings"
}

const Order: Record<PackRow["status"], number> = {
    "checked": 0,
    "unchecked": 1,
    "unknown": 2,
    "no-profit": 3,
    "no-bids": 4,
    "no-listings": 5
};

function getRow(
    pack: Pack,
    price: {hash: string, value: number|null}|undefined,
    bids: Record<string, TMarketBid>,
    sack: TMarketBid|null
): PackRow {
    const hash = price?.hash ?? `${pack.appid}-${pack.name} Booster Pack`;
    const row: PackRow = {...pack, hash, cost: null, received: null, profit: null, potential: 0, status: "unknown"};
    if (!sack || sack.lowestListing <= 0) {
        return row;
    }
    row.cost = getGemsCost(pack.gems, sack.lowestListing);

    const bid = bids[hash];
    if (bid && bid.currency === sack.currency) {
        row.profit = getPackProfit(pack.gems, bid, sack);
        if (row.profit !== null) {
            row.received = getReceived(bid.amount);
        }
        row.status = row.profit === null ? "no-bids" : "checked";
    } else if (price?.value === null) {
        row.status = "no-listings";
    } else if (price) {
        row.potential = getReceived(Math.round(price.value * 100)) - row.cost;
        row.status = row.potential > 0 ? "unchecked" : "no-profit";
    }
    return row;
}

/** Best profit first, then the ones that could still make one */
export default function getPackRows(
    packs: Pack[],
    prices: Map<number, {hash: string, value: number|null}>,
    bids: Record<string, TMarketBid>,
    sack: TMarketBid|null
): PackRow[] {
    return packs
        .map(pack => getRow(pack, prices.get(pack.appid), bids, sack))
        .sort((a, b) => Order[a.status] - Order[b.status]
            || (b.profit ?? 0) - (a.profit ?? 0)
            || b.potential - a.potential
            || a.name.localeCompare(b.name));
}
