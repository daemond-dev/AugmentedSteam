import {type InventoryItem, ItemType} from "@Background/Modules/Inventory/_types";
import getCardAverage, {getMiddle, isHighPrice, MinToCompare} from "@Content/Features/Community/BoosterCreator/cardAverage";
import {countCopies} from "@Content/Features/Community/Inventory/ManageItems/itemList";
import getOldest from "@Content/Features/Community/Inventory/ManageItems/oldest";
import {CardsPerBooster} from "@Content/Modules/Market/GemCosts";
import {getCurrent} from "@Content/Modules/Market/bidPrice";
import {canBeBid} from "@Content/Modules/Market/OwnAccounts";
import {getReceived} from "@Content/Modules/Market/profit";
import type {SavedMarket} from "@Content/Modules/Market/savedMarket";
import {MinSales} from "@Content/Modules/Market/SoldCounts";

// All amounts are in hundredths, and what's received is after fees

export type PackOption = "bid"|"list"|"open";

/** What one of the user's booster packs brings, in each of the three ways to use it */
export interface OwnedPack {
    item: InventoryItem,
    copies: number,
    sellable: number, // copies that can be sold right now
    ownedCards: number, // different normal cards of this game the user has

    bid: { // undefined when it isn't loaded, null without bids
        price: number,
        received: number,
        wanted: number|null, // at any price
        atPrice: number|null, // copies wanted at this price
        isOwn: boolean, // one of the user's accounts ordered it for this price
    }|null|undefined,
    outdatedBidAt: number|null, // when a bid was loaded that can't be right anymore, it counts as not loaded

    listing: {price: number, forSale: number|null}|null|undefined, // the same
    soldLong: number|null, // in 90 days, null when that isn't loaded
    usual: number|null, // what people paid, null with too few sales
    listReceived: number|null, // at the usual price, or at the lowest listing when that's less
    listLimit: number|null, // at the lowest listing, when past sales don't say what people pay

    open: { // undefined when the cards aren't loaded, null when none are for sale
        received: number, // three average cards
        typical: number, // three cards of the middle price
        listed: number, // different cards
        setSize: number|null,
        thin: number
    }|null|undefined,
    checkable: string[], // cards that could make opening it bring the most, but their sales aren't loaded
    cardSales: string[], // cards whose loaded sales count in opening it, when that could bring the most

    listingStaleAt: number|null, // when the listing should be loaded again
    loadedAt: { // also when the answer was that there are none, null when it isn't loaded or has no time
        bid: number|null,
        listing: number|null,
        sales: number|null,
        cards: number|null,
        cardSales: number|null // the oldest
    },

    best: PackOption|null, // null when that isn't certain, or when two bring the same
    isFromHighCard: boolean // opening brings the most, but not with cards of the middle price
}

function getPack(item: InventoryItem, {bids, packs, cards, recent, ownOrders}: SavedMarket, setSizes: ReadonlyMap<number, number>): OwnedPack {
    const {hash, appid} = item;
    const pack: OwnedPack = {
        item, copies: countCopies(item), sellable: countCopies(item, {marketableOnly: true}), ownedCards: 0,
        bid: undefined, outdatedBidAt: null, listing: undefined, soldLong: null, usual: null, listReceived: null, listLimit: null,
        open: undefined, checkable: [], cardSales: [], best: null, isFromHighCard: false,
        listingStaleAt: null,
        loadedAt: {bid: null, listing: null, sales: null, cards: null, cardSales: null}
    };

    const price = packs.get(appid);
    const {bid: saved, listing, outdatedBidAt} = getCurrent(bids[hash], price?.hash === hash ? price : undefined, null);
    pack.outdatedBidAt = outdatedBidAt;
    if (saved) {
        pack.loadedAt.bid = saved.loadedAt;
        const orders = ownOrders.get(hash) ?? [];
        pack.bid = saved.amount <= 0 ? null : {
            price: saved.amount,
            received: getReceived(saved.amount),
            wanted: saved.wanted ?? null,
            atPrice: saved.bidSteps?.[0]?.[1] ?? null,
            isOwn: orders.some(order => canBeBid(order, saved))
        };
    }

    if (listing) {
        pack.loadedAt.listing = listing.loadedAt;
        pack.listingStaleAt = (listing.isFromBid ? saved?.listingStaleAt : price?.staleAt) ?? null;
        pack.listing = listing.price === null ? null : {price: listing.price, forSale: listing.forSale};
    }

    // Anybody can ask for a high price, so a listing alone only says what it brings at most
    const sales = recent[hash];
    pack.loadedAt.sales = sales?.loadedAt ?? null;
    pack.soldLong = sales?.longCount ?? null;
    pack.usual = sales && sales.longCount >= MinSales ? sales.expected : null;
    if (pack.usual !== null && pack.listing !== undefined) {
        pack.listReceived = getReceived(Math.min(pack.usual, pack.listing?.price ?? Infinity));
    } else if (pack.listing) {
        pack.listLimit = getReceived(pack.listing.price);
    }

    const game = cards.get(appid);
    const average = getCardAverage(game?.cards ?? [], recent);
    let cardSales: string[] = [];
    if (game) {
        const middle = getMiddle(game.cards.map(({price}) => price));
        cardSales = game.cards
            .filter(({hash, price}) => recent[hash] && (game.cards.length < MinToCompare || isHighPrice(price, middle)))
            .map(({hash}) => hash);
        pack.loadedAt.cards = game.loadedAt;
        pack.loadedAt.cardSales = getOldest(cardSales.map(hash => recent[hash]!.loadedAt));
        pack.open = average && {
            received: Math.round(average.average * CardsPerBooster),
            typical: getReceived(middle) * CardsPerBooster,
            listed: average.listed,
            setSize: setSizes.get(appid) ?? null,
            thin: average.thin
        };
    }

    // The user's own order isn't a buyer
    const selling = [pack.bid && !pack.bid.isOwn ? pack.bid.received : null, pack.listReceived].filter(amount => amount !== null);
    const options: Array<[PackOption, number]> = [];
    if (pack.bid && !pack.bid.isOwn) {
        options.push(["bid", pack.bid.received]);
    }
    if (pack.listReceived !== null) {
        options.push(["list", pack.listReceived]);
    }
    if (pack.open) {
        options.push(["open", pack.open.received]);
    }
    options.sort((a, b) => b[1] - a[1]);
    const [first] = options;
    const next = Math.max(options[1]?.[1] ?? 0, pack.listLimit ?? 0); // it could still bring as much as the lowest listing
    if (average && Math.round(average.highest * CardsPerBooster) > Math.max(0, ...selling)) {
        pack.checkable = average.unchecked;
        pack.cardSales = cardSales;
    }
    // A bid that isn't loaded can be as high as the lowest listing, and with nobody selling one it can be anything
    const mostFromBid = pack.bid !== undefined ? 0 : pack.listing ? getReceived(pack.listing.price) : Infinity;
    const canCardsBeatIt = first?.[0] !== "open" && pack.checkable.length > 0;
    if (first && next > 0 && first[1] > next && first[1] >= mostFromBid && pack.open !== undefined && !canCardsBeatIt) {
        pack.best = first[0];
        pack.isFromHighCard = first[0] === "open" && pack.open!.typical <= next;
    }
    return pack;
}

/** The highest amounts first */
export default function getOwnedPacks(items: InventoryItem[], market: SavedMarket, setSizes: ReadonlyMap<number, number>): OwnedPack[] {
    const getHighest = ({bid, listReceived, open}: OwnedPack) => Math.max(bid?.received ?? 0, listReceived ?? 0, open?.received ?? 0);
    const packs = items.filter(({type}) => type === ItemType.BoosterPack);
    const cards = new Map(packs.map(({appid}) => [appid, new Set<string>()]));
    for (const {appid, hash, type, isFoil, isEvent} of items) {
        if (type === ItemType.TradingCard && !isFoil && !isEvent) {
            cards.get(appid)?.add(hash);
        }
    }
    return packs
        .map(item => ({...getPack(item, market, setSizes), ownedCards: cards.get(item.appid)!.size}))
        .sort((a, b) => getHighest(b) - getHighest(a) || a.item.game.localeCompare(b.item.game));
}
