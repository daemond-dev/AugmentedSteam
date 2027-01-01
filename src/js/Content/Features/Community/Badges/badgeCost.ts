import type {BadgeCards} from "@Content/Features/Community/Badges/badgeCards";
import {getPlainHash} from "@Content/Modules/Community/BadgeVisits";
import Price from "@Content/Modules/Currency/Price";
import {formatAge, FreshAge, isOld} from "@Content/Modules/Market/age";
import type {PricedCard} from "@Content/Modules/Market/CardValues";
import {L} from "@Core/Localization/Localization";
import {__badgeCompletionCost} from "@Strings/_strings";

export interface BadgeCost {
    amount: number, // of the lowest listings together
    unpriced: number, // cards nobody sold when the prices were loaded
    text: string,
    shortTexts: string[], // for the binder view, a line each
    changesAt: number // when its age has to be shown
}

/** The same on the badge page and in the list */
export function addPrices(prices: Array<number|null>): {amount: number, unpriced: number} {
    return {
        amount: prices.reduce<number>((sum, price) => sum + (price ?? 0), 0),
        unpriced: prices.filter(price => price === null).length
    };
}

/** @param amount In the user's currency */
export function formatCost({amount, unpriced}: {amount: number, unpriced: number}): string {
    return `${L(__badgeCompletionCost, {cost: new Price(amount).toString()})}${unpriced > 0 ? "+" : ""}`;
}

/**
 * What the missing cards cost at their lowest listings. Null when it isn't certain which ones are missing.
 * @param names Every card of this game that was ever seen for sale
 */
export default function getBadgeCost(cards: BadgeCards, prices: {cards: PricedCard[], loadedAt: number}, names: string[], now: number): BadgeCost|null {
    if (cards.state !== "certain" || (cards.missing === 0 && !cards.isNewer)) {
        return null;
    }
    if (cards.missing === 0) {
        return {amount: 0, unpriced: 0, text: "You have all the cards now", shortTexts: ["You have all the cards now"], changesAt: Infinity};
    }
    const listed = new Map(prices.cards.map(({hash, price}) => [getPlainHash(hash), price / 100]));
    const hashes = cards.hashes ?? Array.from(new Set([...names.map(getPlainHash), ...listed.keys()])).filter(cards.isMissing);
    if (hashes.length > cards.missing) {
        return null; // one of the names isn't a card of this set
    }
    // A card without a name here was never for sale
    const {amount, unpriced} = addPrices(Array.from({length: cards.missing}, (_, i) => listed.get(hashes[i] ?? "") ?? null));
    const age = isOld(prices.loadedAt, now) ? formatAge(prices.loadedAt, now) : null;
    const checked = age ? `, checked ${age}` : "";
    const changesAt = age ? Infinity : prices.loadedAt + FreshAge;
    if (unpriced === cards.missing) {
        return {
            amount, unpriced, changesAt,
            text: `Nobody is selling the ${unpriced === 1 ? "missing card" : `${unpriced} missing cards`}${checked}`,
            shortTexts: [`None for sale${age ? `, ${age}` : ""}`]
        };
    }
    return {
        amount, unpriced, changesAt,
        text: `${formatCost({amount, unpriced})}${unpriced > 0 ? `, ${unpriced} not for sale` : ""}${checked}`,
        shortTexts: [
            `${new Price(amount).toString()}${unpriced > 0 ? "+" : ""}${age ? `, ${age}` : " to complete"}`,
            ...unpriced > 0 ? [`${unpriced} not for sale`] : []
        ]
    };
}
