import Price from "@Content/Modules/Currency/Price";
import {CardsPerBooster} from "@Content/Modules/Market/GemCosts";

/** "$0.06/card" for a booster pack of $0.17 */
export function formatPerCard(packPrice: number, currency?: string): string {
    return `${new Price(packPrice / CardsPerBooster, currency).toString()}/card`;
}

/** The total of several cards with their average. isPartial is for a total that leaves out cards nobody sells. */
export function formatCardsPrice(total: number, count: number, currency?: string, isPartial: boolean = false): string {
    const price = `${new Price(total, currency).toString()}${isPartial ? "+" : ""}`;
    return count > 1 ? `${price} · ${new Price(total / count, currency).toString()}/card` : price;
}

/** The price of a booster pack is always shown with the price per card */
export function formatPackPrice(packPrice: number, currency?: string): string {
    return `${new Price(packPrice, currency).toString()} · ${formatPerCard(packPrice, currency)}`;
}
