import type {PricedCard} from "@Content/Modules/Market/CardValues";
import {CardsPerBooster} from "@Content/Modules/Market/GemCosts";
import {getReceived} from "@Content/Modules/Market/profit";
import {MinSales, type RecentSales} from "@Content/Modules/Market/SoldCounts";

// All cards of a set drop equally often, so most cost about the same. In 83 games, 18 of 625 cards were over this.
// About half of those had sold for that much, so it takes their sales to tell. Cards below it sold for their listing.
const HighRatio = 1.5;
const HighDifference = 2; // hundredths, the lowest prices are only a cent or two apart
export const MinToCompare = 3; // cards, with fewer there's no usual price
export const FewListings = 2; // copies, one or two sellers can ask anything

export interface CardAverage {
    average: number, // after fees, this and the ones below are in hundredths
    highest: number, // the average if every card sold for its listing
    highestForBid: number, // the same without a dearest card, the most a bid can count on
    lowest: number, // and if nobody buys the ones that need their sales
    low: number,
    high: number,
    listed: number, // different cards that are for sale
    unchecked: string[], // market hashes of the ones that need their sales to say what they are worth
    checked: string[], // and of the ones whose sales were used
    lowered: number, // cards listed far above what their sales say
    thin: number, // cards with so few copies for sale that one listing sets the price
    dearest: {hash: string, price: number, average: number}|null // one that really sells far above its set, and the average without it
}

/** What the cards of one pack bring after fees */
export interface OpenedPack {
    received: number,
    oneCard: {hash: string, price: number, received: number}|null // left out of the amount above, with the average that counts it
}

/**
 * The one rule for whether a pack is worth opening, for every list.
 * Most packs don't have the dearest card of the set. When opening only pays because of that one, the pack counts without it.
 * @param other What opening has to beat: the cost of the pack, or what it sells for unopened
 */
export function getOpenedPack({average, dearest}: CardAverage, other: number): OpenedPack {
    const received = Math.round(average * CardsPerBooster);
    const without = Math.round((dearest?.average ?? average) * CardsPerBooster);
    return dearest && received > other && without <= other
        ? {received: without, oneCard: {hash: dearest.hash, price: dearest.price, received}}
        : {received, oneCard: null};
}

/** @param setSize All cards of a set drop equally often */
export function getOneCardNote({hash, price}: NonNullable<OpenedPack["oneCard"]>, setSize: number, format: (amount: number) => string): string {
    const name = hash.replace(/^\d+-/, "").replace(/ \(Trading Card\)$/, "");
    const share = Math.round((1 - (1 - 1 / setSize) ** CardsPerBooster) * 100);
    return `Without ${name}, ${format(price)}. ${share}% of packs have one.`;
}

export function getMiddle(amounts: number[]): number {
    const sorted = [...amounts].sort((a, b) => a - b);
    const half = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[half]! : Math.floor((sorted[half - 1]! + sorted[half]!) / 2);
}

/** Far above the usual price of a card in its set */
export function isHighPrice(price: number, middle: number): boolean {
    return price > middle * HighRatio && price - middle > HighDifference;
}

function isThin(forSale: number|undefined): boolean {
    return forSale !== undefined && forSale <= FewListings;
}

/** One or two sales say as little as one or two listings. Also null when the currency of the sales isn't known. */
export function getPaid({longCount, usual, median}: RecentSales): number|null {
    return longCount >= MinSales ? usual ?? median : null;
}

/**
 * What the average card of a game sells for. A high listing, or one that only one or two sellers ask, needs sales to count.
 * @param isUsable Sales it turns down count as not loaded
 */
export default function getCardAverage(
    cards: PricedCard[],
    sales: Record<string, RecentSales>,
    isUsable: (recent: RecentSales) => boolean = () => true
): CardAverage|null {
    if (cards.length === 0) {
        return null;
    }
    const prices = cards.map(({price}) => price);
    const middle = getMiddle(prices);
    const isComparable = cards.length >= MinToCompare;
    const unchecked: string[] = [];
    const checked: string[] = [];
    let lowered = 0;

    const isAsked = ({price, forSale}: PricedCard) => isComparable && !isHighPrice(price, middle) && !isThin(forSale);
    // A whole set can be overpriced, so its own asking prices don't say what a card without sales is worth
    const trusted = cards.flatMap(card => {
        const recent = sales[card.hash];
        const paid = recent && isUsable(recent) ? getPaid(recent) : null;
        return isAsked(card) ? [card.price] : paid !== null ? [Math.min(card.price, paid)] : [];
    });
    const unsold = isComparable && trusted.length > 0 ? Math.min(middle, getMiddle(trusted)) : 0;

    const counted = cards.map(card => {
        const {hash, price} = card;
        if (isAsked(card)) {
            return price;
        }
        const recent = sales[hash];
        if (!recent || !isUsable(recent)) {
            unchecked.push(hash);
            return Math.min(price, middle);
        }
        checked.push(hash);
        // With too few sales it counts like the others of its set. With too few others there's nothing that says it sells at all.
        const isSold = recent.longCount >= MinSales && (isComparable || recent.count > 0);
        const paid = Math.min(price, getPaid(recent) ?? (isSold ? middle : unsold));
        if (isHighPrice(price, paid)) {
            lowered++;
        }
        return paid;
    });

    // Its sales can say that it isn't that dear, then it does count
    const highestPrice = Math.max(...prices);
    const otherPrices = prices.filter((_, i) => i !== prices.indexOf(highestPrice));
    const highestUsual = Math.max(Math.floor(middle * HighRatio), middle + HighDifference);

    const top = counted.indexOf(Math.max(...counted));
    const isDear = isComparable && isHighPrice(counted[top]!, middle);

    const getAverage = (amounts: number[]) => amounts.reduce((sum, amount) => sum + getReceived(amount), 0) / amounts.length;
    return {
        average: getAverage(counted),
        highest: getAverage(prices),
        highestForBid: isComparable ? Math.max(getAverage(otherPrices), getAverage([...otherPrices, Math.min(highestPrice, highestUsual)])) : getAverage(prices),
        lowest: getAverage(counted.map((amount, i) => unchecked.includes(cards[i]!.hash) ? 0 : amount)),
        low: Math.min(...prices),
        high: Math.max(...prices),
        listed: cards.length,
        unchecked,
        checked,
        lowered,
        thin: cards.filter(({forSale}) => isThin(forSale)).length,
        dearest: isDear ? {hash: cards[top]!.hash, price: counted[top]!, average: getAverage(counted.filter((_, i) => i !== top))} : null
    };
}
