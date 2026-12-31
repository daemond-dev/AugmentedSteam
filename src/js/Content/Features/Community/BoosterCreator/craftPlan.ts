import type {PackRow} from "@Content/Features/Community/BoosterCreator/packList";
import type {GemBalance} from "@Content/Modules/Market/CraftablePacks";
import {getReceived} from "@Content/Modules/Market/profit";

const GemsPerSack = 1000;

/** One pack for one account to craft today */
export interface PlanLine {
    row: PackRow,
    isListed: boolean, // for its usual price. Otherwise it's sold to a buyer who's there now.
    price: number, // what the buyer pays, this and the profit in hundredths
    profit: number,
    skipped: PlanSkip|null // on the last copy of a game that more accounts can craft
}

export interface PlanSkip {
    crafters: number,
    planned: number, // copies
    reason: "wanted"|"next-bid"|"unknown"|"sold"|"listed",
    count: number, // wanted, sold in 30 days or for sale already
    soldLong: number, // in 90 days
    nextBid: number|null
}

export interface PlanAccount {
    steamId: string,
    lines: PlanLine[], // best profit first
    gems: number, // for all of them
    bidProfit: number,
    listProfit: number,
    balance: GemBalance|null,
    missing: number|null, // sacks, for packs that can be sold. Null when the balance isn't known.
    spare: number|null // whole sacks that are left after the plan
}

export interface PlanInput {
    steamId: string,
    gems: GemBalance|null
}

export interface SackMove {
    from: string, // Steam IDs
    to: string,
    sacks: number
}

/** The first account is the one that's signed in */
function getCrafters({isMine, availableAt, others}: PackRow, own: string): string[] {
    return [
        ...isMine && availableAt === null ? [own] : [],
        ...others.filter(other => other.availableAt === null).map(({steamId}) => steamId)
    ];
}

/** What each copy sells to, the best bid first. The highest one is known without the others. */
function getBids({bid, bidSteps, ownBids, crafters}: PackRow): number[] {
    if (!bidSteps) {
        return bid !== null && ownBids.length === 0 ? [bid] : [];
    }
    return bidSteps.flatMap(([price, copies]) => Array<number>(Math.min(copies, crafters)).fill(price));
}

/** How many more the market takes in a month, going by the last one. What the accounts have for sale already comes first. */
function getRoom({soldRecently, soldLong, ownListings}: PackRow): {sold: number, listed: number} {
    return {
        sold: soldRecently || (soldLong ? 1 : 0), // most packs that don't sell every month still sell
        listed: ownListings.reduce((sum, {copies}) => sum + copies, 0)
    };
}

function planRow(row: PackRow, copies: number): PlanLine[] {
    const lines: PlanLine[] = [];
    const bids = getBids(row);
    const {sold, listed} = getRoom(row);
    let room = sold - listed;
    for (let i = 0; i < copies; ++i) {
        const bid = bids[i];
        const profit = bid !== undefined && row.cost !== null ? getReceived(bid) - row.cost : 0;
        if (bid !== undefined && profit > 0) {
            lines.push({row, isListed: false, price: bid, profit, skipped: null});
        } else if (row.listPrice !== null && (row.listProfit ?? 0) > 0 && room > 0) {
            --room;
            lines.push({row, isListed: true, price: row.listPrice, profit: row.listProfit!, skipped: null});
        } else {
            const last = lines[lines.length - 1];
            if (last) {
                const isByList = (row.listProfit ?? 0) > 0;
                last.skipped = {
                    crafters: copies,
                    planned: i,
                    reason: isByList ? (listed > 0 ? "listed" : "sold")
                        : bid !== undefined ? "next-bid"
                        : row.bidSteps === null && (row.wantedByOthers ?? Infinity) > i ? "unknown" : "wanted",
                    count: isByList ? (listed > 0 ? listed : row.soldRecently ?? 0) : i,
                    soldLong: row.soldLong ?? 0,
                    nextBid: bid ?? null
                };
            }
            break;
        }
    }
    return lines;
}

/**
 * What each account can craft today with a profit. A game counts for as many accounts as the market takes copies.
 * When it's less than all of them, the ones with enough gems come first, then the one that's signed in.
 */
export function getCraftPlan(rows: PackRow[], accounts: PlanInput[]): PlanAccount[] {
    const own = accounts[0]!.steamId;
    const result = new Map(accounts.map(({steamId, gems}): [string, PlanAccount] => [steamId, {
        steamId, lines: [], gems: 0, bidProfit: 0, listProfit: 0, balance: gems, missing: null, spare: null
    }]));
    const games = rows
        .map(row => {
            const crafters = getCrafters(row, own);
            return {row, crafters, lines: planRow(row, crafters.length)};
        })
        .filter(({lines}) => lines.length > 0)
        .sort((a, b) => b.lines[0]!.profit - a.lines[0]!.profit);

    for (const {row, crafters, lines} of games) {
        const isShort = (id: string) => {
            const {balance, gems} = result.get(id)!;
            return balance !== null && balance.tradable < gems + row.gems;
        };
        const order = [...crafters].sort((a, b) => Number(isShort(a)) - Number(isShort(b)));
        for (const [i, line] of lines.entries()) {
            const account = result.get(order[i]!)!;
            account.lines.push(line);
            account.gems += row.gems;
            account[line.isListed ? "listProfit" : "bidProfit"] += line.profit;
        }
    }
    for (const account of result.values()) {
        account.lines.sort((a, b) => b.profit - a.profit);
        // A pack takes over the trade restriction of the gems it's made with, so the others don't count for one that's sold
        if (account.balance) {
            const left = account.balance.tradable - account.gems;
            account.missing = Math.max(0, Math.ceil(-left / GemsPerSack));
            account.spare = Math.max(0, Math.floor(left / GemsPerSack));
        }
    }
    return Array.from(result.values());
}

/** Packs with a profit if listed that nobody crafts, because what's for sale already is enough for a month. Best profit first. */
export function getLeftOut(rows: PackRow[], own: string): PackRow[] {
    return rows
        .filter(row => {
            const {length} = getCrafters(row, own);
            return length > 0 && (row.listProfit ?? 0) > 0 && getRoom(row).listed > 0 && planRow(row, length).length === 0;
        })
        .sort((a, b) => b.listProfit! - a.listProfit!);
}

/** Sacks from accounts that have some left to the ones that are short. What's still missing after that has to be bought. */
export function getSackMoves(plan: PlanAccount[]): SackMove[] {
    const spare = new Map(plan.map(({steamId, spare}) => [steamId, spare ?? 0]));
    const moves: SackMove[] = [];
    for (const {steamId: to, missing} of plan) {
        let left = missing ?? 0;
        for (const [from, sacks] of spare) {
            const moved = Math.min(left, sacks);
            if (moved > 0) {
                spare.set(from, sacks - moved);
                left -= moved;
                moves.push({from, to, sacks: moved});
            }
        }
    }
    return moves;
}
