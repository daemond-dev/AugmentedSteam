import type {TBuyOrder} from "@Content/Modules/Market/BuyOrders";
import GameMarkets from "@Content/Modules/Market/GameMarkets";
import GemItems from "@Content/Modules/Market/GemItems";
import GemTypeValues, {isFoilHash} from "@Content/Modules/Market/GemTypeValues";
import MarketBids, {type KeptBid, type TMarketBid} from "@Content/Modules/Market/MarketBids";
import {getCurrentItems} from "@Content/Modules/Market/savedMarket";
import MarketStatus from "@Content/Modules/Market/MarketStatus";
import {getGemsCost, getReceived, hasKnownFees} from "@Content/Modules/Market/profit";
import OwnAccounts, {canBeBid} from "@Content/Modules/Market/OwnAccounts";
import SoldCounts from "@Content/Modules/Market/SoldCounts";
import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
import {ItemType} from "@Background/Modules/Inventory/_types";
import LocalStorage from "@Core/Storage/LocalStorage";

const CommunityAppid = 753;

export function isPackHash(marketHash: string): boolean {
    return marketHash.endsWith(" Booster Pack");
}

/** What's known about the item of an order, everything can be missing */
export interface OrderFacts {
    isClosed?: boolean,
    bid?: TMarketBid|null,
    usual?: {amount: number, currency: string, loadedAt?: number}|null, // what people paid for a pack, see RecentSales.expected
    gems?: number|null,
    sack?: TMarketBid|null
}

/** All amounts are in hundredths */
export interface OrderCheck {
    isClosed: boolean, // it can't be filled anymore
    outbid: number|null, // by how much, null when it isn't or when that isn't known
    isHighest: boolean|null, // or as high as the highest bid, null when no bid is known
    loss: {usual: number, amount: number, loadedAt?: number}|null, // for packs, 0 when nothing is left after the fees. The time is of the sales.
    gems: {count: number, saved: number}|null // when the order pays less than the gems cost in a sack
}

/** What there is to say about a buy order, from numbers that are there already */
export default function checkOrder(
    {price, currency, marketHash}: Pick<TBuyOrder, "price"|"currency"|"marketHash">,
    {isClosed = false, bid, usual, gems, sack}: OrderFacts
): OrderCheck {
    const result: OrderCheck = {isClosed, outbid: null, isHighest: null, loss: null, gems: null};
    if (isClosed) {
        return result; // Steam keeps the old bids, they say nothing anymore
    }
    if (bid && bid.currency === currency) {
        result.isHighest = bid.amount <= price;
        result.outbid = result.isHighest ? null : bid.amount - price;
    }
    if (isPackHash(marketHash) && usual && usual.currency === currency && hasKnownFees(currency)) {
        const amount = price - getReceived(usual.amount);
        result.loss = amount >= 0 ? {usual: usual.amount, amount, loadedAt: usual.loadedAt} : null;
    }
    if (gems && sack && sack.currency === currency && sack.lowestListing > 0) {
        const saved = getGemsCost(gems, sack.lowestListing) - price;
        result.gems = saved > 0 ? {count: gems, saved} : null;
    }
    return result;
}

export interface CheckedOrder {
    order: TBuyOrder,
    check: OrderCheck,
    bid: KeptBid|null, // also null when a later listing rules it out
    outdatedBidAt: number|null, // when that one was loaded
    isOtherAccount: boolean, // the highest bid can be the one of another account of the user
    owned: number // copies of a card the user has
}

export interface CheckedOrders {
    orders: CheckedOrder[],
    itemsLoadedAt: number|null // when the user's items were, null when they aren't saved
}

/** The first ones are the most worth looking at */
function getRank({check, owned}: CheckedOrder): number {
    return [check.isClosed, check.loss !== null, owned > 0, check.outbid !== null, check.gems !== null, true].indexOf(true);
}

/** Checks all orders against what's saved. Sends nothing, so not everything is known about each one. */
export async function checkOrders(steamId: string, orders: TBuyOrder[]): Promise<CheckedOrders> {
    const appids = [...new Set(orders.map(({appid}) => appid))];
    const [games, sales, itemGems, foilGems, own, inventory] = await Promise.all([
        GameMarkets.getSaved(),
        SoldCounts.getAllRecent(CommunityAppid),
        GemItems.getGems(),
        GemTypeValues.getFoils(),
        OwnAccounts.getAllOrders(steamId),
        LocalStorage.get("inventory")
    ]);
    const current = new Map(await Promise.all(appids.map(async appid => [appid, await getCurrentItems(appid)] as const)));
    const statuses = new Map(await Promise.all(appids.map(async appid => [appid, await MarketStatus.getAllSaved(appid)] as const)));
    const sack = await MarketBids.getSavedSack();

    const items = inventory?.steamId === steamId ? inventory : null;
    const cards = new Map(items?.items
        .filter(({type}) => type === ItemType.TradingCard)
        .map(({hash, assets}) => [hash, assets.reduce((sum, {amount}) => sum + amount, 0)]));

    const checked = orders.map((order): CheckedOrder => {
        const {appid, marketHash} = order;
        const isSteam = appid === CommunityAppid;
        const game = parseInt(marketHash);
        const {bid, outdatedBidAt} = current.get(appid)!(marketHash);
        const recent = isSteam ? sales[marketHash] : null;
        return {
            order,
            bid,
            outdatedBidAt,
            isOtherAccount: isSteam && bid !== null && (own.get(marketHash) ?? []).some(other =>
                other.steamId !== steamId && canBeBid(other, bid)
            ),
            owned: isSteam ? cards.get(marketHash) ?? 0 : 0,
            check: checkOrder(order, {
                isClosed: statuses.get(appid)?.[marketHash] === false || (isSteam && games.get(game) === false),
                bid,
                usual: recent?.expected ? {amount: recent.expected, currency: CurrencyManager.storeCurrency, loadedAt: recent.loadedAt} : null,
                gems: isSteam ? itemGems[marketHash] ?? (isFoilHash(marketHash) ? foilGems.get(game) : null) : null,
                sack
            })
        };
    });
    return {
        orders: checked.sort((a, b) => getRank(a) - getRank(b)
            || (b.check.outbid ?? 0) - (a.check.outbid ?? 0) || a.order.marketHash.localeCompare(b.order.marketHash)),
        itemsLoadedAt: items?.loadedAt ?? null
    };
}
