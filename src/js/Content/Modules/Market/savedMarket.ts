import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
import CardValues, {type PricedCard} from "@Content/Modules/Market/CardValues";
import ItemPrices, {type KeptPrice, type PackPrice} from "@Content/Modules/Market/ItemPrices";
import MarketBids, {type KeptBid} from "@Content/Modules/Market/MarketBids";
import OwnAccounts, {type OwnOrder} from "@Content/Modules/Market/OwnAccounts";
import SoldCounts, {type RecentSales} from "@Content/Modules/Market/SoldCounts";

const CommunityAppid = 753;

/** What was loaded in the last day, by market hash or game. Every number that can be older than an hour says when it was loaded. */
export interface SavedMarket {
    bids: Record<string, KeptBid>,
    prices: Record<string, KeptPrice>,
    packs: ReadonlyMap<number, PackPrice>,
    cards: ReadonlyMap<number, {cards: PricedCard[], loadedAt: number}>, // normal ones
    recent: Record<string, RecentSales>,
    missing: ReadonlySet<string>, // names Steam doesn't know
    ownOrders: ReadonlyMap<string, OwnOrder[]>
}

export const NothingSaved: SavedMarket = {bids: {}, prices: {}, packs: new Map(), cards: new Map(), recent: {}, missing: new Set(), ownOrders: new Map()};

/** Sends nothing. Everything is in the user's currency. */
export default async function getSavedMarket(steamId: string): Promise<SavedMarket> {
    const [bids, prices, packs, cards, recent, missing, ownOrders] = await Promise.all([
        MarketBids.getAllKept(CommunityAppid),
        ItemPrices.getKept(),
        ItemPrices.getKeptPacks(),
        CardValues.getKept(),
        SoldCounts.getAllRecent(CommunityAppid),
        MarketBids.getAllMissing(CommunityAppid),
        OwnAccounts.getOrders(steamId)
    ]);
    const currency = CurrencyManager.storeCurrency;
    return {
        bids: Object.fromEntries(Object.entries(bids).filter(([, bid]) => bid.currency === currency)),
        prices, packs, cards, recent, missing, ownOrders
    };
}
