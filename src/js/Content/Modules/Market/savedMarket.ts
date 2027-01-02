import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
import {getCurrent, type CurrentItem} from "@Content/Modules/Market/bidPrice";
import CardPrices from "@Content/Modules/Market/CardPrices";
import CardValues, {type KeptCards} from "@Content/Modules/Market/CardValues";
import ItemPrices, {type KeptPrice, type PackPrice} from "@Content/Modules/Market/ItemPrices";
import MarketBids, {type KeptBid} from "@Content/Modules/Market/MarketBids";
import OwnAccounts, {type OwnOrder} from "@Content/Modules/Market/OwnAccounts";
import {getSalesRates, getStaleAges, type GetSalesRate} from "@Content/Modules/Market/marketSpeed";
import SoldCounts, {type RecentSales} from "@Content/Modules/Market/SoldCounts";

const CommunityAppid = 753;

/** What was loaded, by market hash or game, however long ago. Every number that can be older than an hour says when it was loaded. */
export interface SavedMarket {
    bids: Record<string, KeptBid>,
    prices: Record<string, KeptPrice>,
    packs: ReadonlyMap<number, PackPrice>,
    cards: ReadonlyMap<number, KeptCards>, // normal ones
    recent: Record<string, RecentSales>,
    missing: ReadonlySet<string>, // names Steam doesn't know
    ownOrders: ReadonlyMap<string, OwnOrder[]>, // see canBeBid
    getRate: GetSalesRate
}

export const NothingSaved: SavedMarket = {bids: {}, prices: {}, packs: new Map(), cards: new Map(), recent: {}, missing: new Set(), ownOrders: new Map(), getRate: () => null};

export type CurrentItems = (marketHash: string) => CurrentItem<KeptBid>;

/**
 * What's known about each item of a game now, by market hash. It can be months old, so it's only for what shows the age. Sends nothing.
 * An order can be in another currency than the user's, so a bid is given back in any. The listings are only in the user's.
 */
export async function getCurrentItems(appid: number): Promise<CurrentItems> {
    const currency = CurrencyManager.storeCurrency;
    const isSteam = appid === CommunityAppid;
    const [bids, prices, cards, getStaleAge] = await Promise.all([
        MarketBids.getAllKept(appid),
        isSteam ? ItemPrices.getKept() : {} as Record<string, KeptPrice>,
        isSteam ? CardPrices.getKept(currency) : null,
        getStaleAges(appid)
    ]);
    const getPrice = (hash: string): KeptPrice|undefined => {
        const price = prices[hash];
        const card = cards?.get(hash);
        return card && card.loadedAt > (price?.loadedAt ?? 0)
            ? {value: card.price === null ? null : card.price / 100, forSale: card.price === null ? 0 : null, loadedAt: card.loadedAt, staleAt: card.loadedAt + getStaleAge(hash)}
            : price;
    };
    return hash => {
        const bid = bids[hash];
        const item = getCurrent(bid, getPrice(hash), currency);
        return bid && bid.currency !== currency ? {...item, bid} : item;
    };
}

/** Sends nothing. Everything is in the user's currency. */
export default async function getSavedMarket(steamId: string): Promise<SavedMarket> {
    const [bids, prices, packs, cards, recent, missing, ownOrders, getRate] = await Promise.all([
        MarketBids.getAllKept(CommunityAppid),
        ItemPrices.getKept(),
        ItemPrices.getKeptPacks(),
        CardValues.getKept(),
        SoldCounts.getAllRecent(CommunityAppid),
        MarketBids.getAllMissing(CommunityAppid),
        OwnAccounts.getAllOrders(steamId),
        getSalesRates(CommunityAppid)
    ]);
    const currency = CurrencyManager.storeCurrency;
    return {
        bids: Object.fromEntries(Object.entries(bids).filter(([, bid]) => bid.currency === currency)),
        prices, packs, cards, recent, missing, ownOrders, getRate
    };
}
