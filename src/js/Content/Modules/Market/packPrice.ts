import Price from "@Content/Modules/Currency/Price";
import {CardsPerBooster} from "@Content/Modules/Market/GemCosts";

/** "$0.06/card" for a booster pack of $0.17 */
export function formatPerCard(packPrice: number, currency?: string): string {
    return `${new Price(packPrice / CardsPerBooster, currency).toString()}/card`;
}

/** The price of a booster pack is always shown with the price per card */
export function formatPackPrice(packPrice: number, currency?: string): string {
    return `${new Price(packPrice, currency).toString()} · ${formatPerCard(packPrice, currency)}`;
}
