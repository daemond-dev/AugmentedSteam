import {canPrice, type BadgeCards} from "@Content/Features/Community/Badges/badgeCards";
import {getPlainHash} from "@Content/Modules/Community/BadgeVisits";
import Price from "@Content/Modules/Currency/Price";
import {formatAge, FreshAge, isOld} from "@Content/Modules/Market/age";
import type {CardPrice} from "@Content/Modules/Market/CardPrices";
import type {PricedCard} from "@Content/Modules/Market/CardValues";
import type {KeptBid} from "@Content/Modules/Market/MarketBids";
import type {GetSalesRate, GetStaleAge} from "@Content/Modules/Market/marketSpeed";
import getSmartCost, {type MissingCard} from "@Content/Modules/Market/smartCost";
import {L} from "@Core/Localization/Localization";
import {__badgeCompletionCost} from "@Strings/_strings";

export interface BadgeCost {
    amount: number, // of smart bids or of the lowest listings, see getSmartCost
    unpriced: number, // cards nobody sold when the prices were loaded
    text: string,
    shortTexts: string[], // for the binder view, a line each
    changesAt: number, // when its age has to be shown
    loadedAt: number|null, // the oldest of its prices, null when it needs none
    staleAt: number // when one of them should be loaded again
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

/** @param amount In the user's currency */
export function formatSmartCost(amount: number): string {
    return `${formatCost({amount, unpriced: 0})} with smart bids`;
}

/**
 * What the missing cards cost with smart bids, or at their lowest listings without enough bids. Null when it isn't certain which ones are missing.
 * Also null when one of them has no price, without a search for the whole game nothing says that nobody sells it.
 * @param game What a search for all cards of the game found
 * @param getPrice What was loaded about one card
 * @param getStaleAge How long the price of a card stays good
 * @param getBid The saved bid on a card
 * @param getRate How often a card sells
 * @param names Every card of this game that was ever seen for sale
 */
export default function getBadgeCost(
    cards: BadgeCards,
    game: {cards: PricedCard[], loadedAt: number}|null,
    getPrice: (marketHash: string) => CardPrice|null,
    getStaleAge: GetStaleAge,
    getBid: (marketHash: string) => KeptBid|null,
    getRate: GetSalesRate,
    names: string[],
    now: number
): BadgeCost|null {
    if (!canPrice(cards, now) || (cards.missing === 0 && !cards.isNewer)) {
        return null;
    }
    if (cards.missing === 0) {
        return game && {amount: 0, unpriced: 0, text: "You have all the cards now", shortTexts: ["You have all the cards now"], changesAt: Infinity, loadedAt: null, staleAt: Infinity};
    }
    const listed = new Map(game?.cards.map(({hash, price}) => [hash, price]));
    const known: Map<string, CardPrice & {staleAt: number}> = new Map();
    for (const hash of new Set([...names, ...listed.keys()])) {
        const single = getPrice(hash);
        const price = single && single.loadedAt >= (game?.loadedAt ?? 0) ? single
            : game && {price: listed.get(hash) ?? null, loadedAt: game.loadedAt};
        if (price) {
            known.set(getPlainHash(hash), {...price, staleAt: price.loadedAt + getStaleAge(hash)});
        }
    }
    const hashes = cards.hashes ?? Array.from(new Set(names.concat(...listed.keys()).map(getPlainHash))).filter(cards.isMissing);
    if (hashes.length > cards.missing) {
        return null; // one of the names isn't a card of this set
    }
    if (hashes.length === cards.missing) {
        const bids: Map<string, Pick<MissingCard, "bid"|"salesPerDay">> = new Map();
        for (const hash of [...hashes, ...names, ...listed.keys()]) {
            const bid = getBid(hash);
            if (bid) {
                bids.set(getPlainHash(hash), {bid, salesPerDay: getRate(hash)});
            }
        }
        const smart = getSmartCost(hashes.map(hash => ({bid: null, salesPerDay: null, ...bids.get(hash), listing: known.get(hash) ?? null})), now);
        if (smart) {
            const amount = smart.amount / 100;
            const age = isOld(smart.loadedAt, now) ? formatAge(smart.loadedAt, now) : null;
            return {
                amount, unpriced: 0, loadedAt: smart.loadedAt, staleAt: smart.staleAt,
                changesAt: [smart.loadedAt + FreshAge, smart.staleAt].find(time => time > now) ?? Infinity,
                text: `${formatSmartCost(amount)}${age ? `, checked ${age}` : ""}`,
                shortTexts: [`${new Price(amount).toString()}${age ? `, ${age}` : " to complete"}`, "with smart bids"]
            };
        }
    }
    // A card without a name here was never for sale
    const prices = Array.from({length: cards.missing}, (_, i) => known.get(hashes[i] ?? "") ?? (game && {price: null, loadedAt: game.loadedAt, staleAt: game.loadedAt + getStaleAge("")}))
        .filter(price => price !== null);
    if (prices.length < cards.missing) {
        return null;
    }
    const loadedAt = Math.min(...prices.map(price => price.loadedAt));
    const {amount, unpriced} = addPrices(prices.map(({price}) => price === null ? null : price / 100));
    const age = isOld(loadedAt, now) ? formatAge(loadedAt, now) : null;
    const checked = age ? `, checked ${age}` : "";
    const staleAt = Math.min(...prices.map(price => price.staleAt));
    const changesAt = [loadedAt + FreshAge, staleAt].find(time => time > now) ?? Infinity;
    if (unpriced === cards.missing) {
        return {
            amount, unpriced, changesAt, loadedAt, staleAt,
            text: `Nobody is selling the ${unpriced === 1 ? "missing card" : `${unpriced} missing cards`}${checked}`,
            shortTexts: [`None for sale${age ? `, ${age}` : ""}`]
        };
    }
    return {
        amount, unpriced, changesAt, loadedAt, staleAt,
        text: `${formatCost({amount, unpriced})}${unpriced > 0 ? `, ${unpriced} not for sale` : ""}${checked}`,
        shortTexts: [
            `${new Price(amount).toString()}${unpriced > 0 ? "+" : ""}${age ? `, ${age}` : " to complete"}`,
            ...unpriced > 0 ? [`${unpriced} not for sale`] : []
        ]
    };
}
