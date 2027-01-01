import type {PricedCard} from "@Content/Modules/Market/CardValues";
import {getReceived} from "@Content/Modules/Market/profit";
import type {RecentSales} from "@Content/Modules/Market/SoldCounts";

// All cards of a set drop equally often, so most cost about the same. In 83 games, 18 of 625 cards were over this.
// About half of those had sold for that much, so it takes their sales to tell. Cards below it sold for their listing.
const HighRatio = 1.5;
const HighDifference = 2; // hundredths, the lowest prices are only a cent or two apart
export const MinToCompare = 3; // cards, with fewer there's no usual price
export const FewListings = 2; // copies, one or two sellers can ask anything

export interface CardAverage {
    average: number, // after fees, this and the ones below are in hundredths
    highest: number, // the average if every card sold for its listing
    low: number,
    high: number,
    listed: number, // different cards that are for sale
    unchecked: string[], // market hashes of the ones that need their sales to say what they are worth
    checked: string[], // and of the ones whose sales were used
    lowered: number, // cards that count for less than their listing, because of their sales
    thin: number // cards with so few copies for sale that one listing sets the price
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

/**
 * What the average card of a game sells for. A high listing only counts when people pay that much.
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

    const counted = cards.map(({hash, price}) => {
        if (isComparable && !isHighPrice(price, middle)) {
            return price;
        }
        const recent = sales[hash];
        if (!recent || !isUsable(recent)) {
            unchecked.push(hash);
            return Math.min(price, middle);
        }
        checked.push(hash);
        // Without sales it counts like the others of its set. With too few others there's nothing that says it sells at all.
        const isUnsold = recent.count === 0 && !isComparable;
        const paid = Math.min(price, recent.usual ?? recent.median ?? (isUnsold ? 0 : middle));
        if (paid < price) {
            lowered++;
        }
        return paid;
    });

    const getAverage = (amounts: number[]) => amounts.reduce((sum, amount) => sum + getReceived(amount), 0) / amounts.length;
    return {
        average: getAverage(counted),
        highest: getAverage(prices),
        low: Math.min(...prices),
        high: Math.max(...prices),
        listed: cards.length,
        unchecked,
        checked,
        lowered,
        thin: cards.filter(({forSale}) => forSale !== undefined && forSale <= FewListings).length
    };
}
