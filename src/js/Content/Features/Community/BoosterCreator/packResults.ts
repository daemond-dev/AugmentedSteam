import getPackRows, {getBidProfit, mergePacks, type PackData, type PackRow} from "@Content/Features/Community/BoosterCreator/packList";
import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
import {FreshAge, isOld, ListAge} from "@Content/Modules/Market/age";
import CardValues from "@Content/Modules/Market/CardValues";
import CraftablePacks from "@Content/Modules/Market/CraftablePacks";
import GameMarkets from "@Content/Modules/Market/GameMarkets";
import ItemPrices from "@Content/Modules/Market/ItemPrices";
import MarketBids, {type KeptSack} from "@Content/Modules/Market/MarketBids";
import MarketStatus from "@Content/Modules/Market/MarketStatus";
import OwnAccounts, {type OwnListing, type OwnOrder} from "@Content/Modules/Market/OwnAccounts";
import PackResults, {type PackCheck} from "@Content/Modules/Market/PackResults";
import SoldCounts from "@Content/Modules/Market/SoldCounts";

const CommunityAppid = 753;

type SavedPackData = Required<Omit<PackData, "gemBasis"|"now"|"sack">> & {sack: KeptSack|null};

/** Everything the list of booster packs is worked out from, however old. Sends nothing. */
export async function getSavedPackData(steamId: string|null): Promise<SavedPackData> {
    const [prices, bids, sold, recent, keptCards, sack, notFound, isOpen, games, results, ownOrders, ownListings] = await Promise.all([
        ItemPrices.getKeptPacks(),
        MarketBids.getAllKept(CommunityAppid),
        SoldCounts.getAllSaved(CommunityAppid),
        SoldCounts.getAllRecent(CommunityAppid),
        CardValues.getKept(),
        MarketBids.getKeptSack(),
        MarketBids.getAllMissing(CommunityAppid),
        MarketStatus.getAllSaved(CommunityAppid),
        GameMarkets.getSaved(),
        PackResults.getAll(),
        steamId ? OwnAccounts.getAllOrders(steamId) : new Map<string, OwnOrder[]>(),
        steamId ? OwnAccounts.getListings(steamId) : new Map<string, OwnListing[]>()
    ]);
    return {
        prices, bids, sold, recent, notFound, isOpen, games, results, ownOrders, ownListings,
        cards: new Map(Array.from(keptCards, ([appid, {cards}]) => [appid, cards])),
        cardTimes: keptCards,
        sack: sack?.currency === CurrencyManager.storeCurrency ? sack : null
    };
}

/**
 * One result for each time a pack's bid was loaded, so the same bid isn't counted twice.
 * Only with a gem price that was loaded within an hour of the bid, another one says nothing about that moment.
 * The clock doesn't matter: a load of a thousand bids ends long after its first ones.
 * @param rows With the gems at the lowest sack listing, so results of different days compare
 */
export function getPackChecks(rows: PackRow[], {bids, sack}: Pick<SavedPackData, "bids"|"sack">): Array<{appid: number, check: PackCheck}> {
    if (!sack) {
        return [];
    }
    const now = Date.now();
    const {loadedAt, lowestListing: sackPrice} = sack;
    // Without sales there's no profit if listed, the saved one stays. Ones that were stale when the bid was loaded say nothing about that day.
    const isNew = (amount: number|null, saved: number|null) => amount !== null && amount !== saved;
    return rows
        // An older bid was saved when it was new. Sales and listings loaded since then would change what that day came to.
        .filter(({status, bidAt}) => (status === "checked" || status === "no-bids") && !isOld(bidAt, now, ListAge) && bidAt !== null && Math.abs(bidAt - loadedAt) < FreshAge)
        .filter(({hash}) => !bids[hash]?.isFilled) // the user sold a pack to it, what's left isn't what that day came to
        .map(row => ({
            ...row,
            profit: getBidProfit(row), // a buy order of the user's own isn't a sale
            ...(row.salesStaleAt ?? Infinity) <= row.bidAt! ? {listProfit: null, flipProfit: null} : {}
        }))
        .filter(({bidAt, lastCheck, profit, listProfit, flipProfit}) => !lastCheck || lastCheck.at < bidAt!
            || (lastCheck.at === bidAt && (lastCheck.now !== profit || isNew(listProfit, lastCheck.listed) || isNew(flipProfit, lastCheck.flip))))
        .map(({appid, bidAt, profit, listProfit, flipProfit}) => (
            {appid, check: {at: bidAt!, now: profit, listed: listProfit, flip: flipProfit, sack: sackPrice}}
        ));
}

/** The same without the list, for a load that goes on on another page. Before the gem price is loaded again, and at the end. */
export async function recordPackResults(steamId: string): Promise<void> {
    const now = Date.now();
    const [data, accounts] = await Promise.all([getSavedPackData(steamId), CraftablePacks.getOthers("")]); // the others of nobody are all of them
    const rows = getPackRows(mergePacks([], accounts, now), {...data, now});
    await PackResults.record(getPackChecks(rows, data));
}
