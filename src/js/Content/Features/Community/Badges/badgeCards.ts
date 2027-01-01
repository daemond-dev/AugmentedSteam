import type {InventoryItem} from "@Background/Modules/Inventory/_types";
import {type BadgeVisit, getPlainHash} from "@Content/Modules/Community/BadgeVisits";
import type {Purchase} from "@Content/Modules/Market/Purchases";

/** How old something may be that says which cards the user has, when the page only shows a few of them */
export const CardsAge = 24 * 60 * 60 * 1000;

const CostsAge = 7 * CardsAge; // the same for what the missing ones cost

/** A badge that can still be made, as the page shows it */
export interface BadgeRow {
    appid: number,
    collected: number,
    size: number,
    // The pictures of at most 5 cards, whatever the size of the set. Never enough to count with.
    ownedIcons: string[],
    missingIcons: string[]
}

export interface CardSources {
    items: InventoryItem[]|null, // the cards of this game the user has, null when no items are saved
    itemsAt: number, // when their load started
    visit: BadgeVisit|null,
    purchases: Purchase[], // cards of this game, the first one first
    pageTimes: number[] // when the page can be from, the first one first
}

/** Which cards of a badge the user doesn't have */
interface FoundCards {
    state: "certain"|"age"|"page", // the others: what's saved is too old, or doesn't agree with the page
    missing: number, // also without the ones bought since the page was made
    isNewer: boolean, // fewer are missing than the page says
    isMissing: (marketHash: string) => boolean, // only for cards
    hashes: string[]|null, // all of them, when their names are known
    changesAt: number // when it isn't certain anymore
}

export interface BadgeCards extends FoundCards {
    at: number // when what it comes from was saved
}

/**
 * What the missing cards cost is shown for longer than the user's bids on them. Only a card that was traded for another one makes it wrong,
 * the page still has the number of cards.
 */
export function canPrice({state, at}: BadgeCards, now: number): boolean {
    return state === "certain" || (state === "age" && at > now - CostsAge);
}

/**
 * Whether the pictures show all the cards the user has, or all the missing ones. Those of a large set don't,
 * and then nothing on the page tells when one card was traded for another.
 */
function showsAll({collected, size, ownedIcons, missingIcons}: BadgeRow): boolean {
    return new Set(ownedIcons).size === collected || new Set(missingIcons).size === size - collected;
}

function getHashes(purchases: Purchase[]): Set<string> {
    return new Set(purchases.map(({marketHash}) => getPlainHash(marketHash)));
}

/**
 * Calls back with what can have been bought before and after the page was made, until it finds what agrees with the page.
 * Orders that are only seen to be gone come last, those can also be cancelled.
 */
function tryAll<T>(purchases: Purchase[], pageTimes: number[], check: (before: Set<string>, after: Set<string>) => T|null): T|null {
    const certain = purchases.filter(({isCertain}) => isCertain);
    const possible = purchases.filter(({isCertain}) => !isCertain);
    for (const others of possible.length > 0 ? [[], possible] : [[]]) {
        for (const time of pageTimes) {
            const result = check(getHashes([...certain.filter(({at}) => at < time), ...others]), getHashes(certain.filter(({at}) => at >= time)));
            if (result) {
                return result;
            }
        }
    }
    return null;
}

/**
 * The page can be an older copy than what's saved, for example after going back to it. The cards bought in between explain the difference then.
 * @param has Whether the user had this card when that was saved
 */
function getBoughtBetween(purchases: Purchase[], pageTimes: number[], savedAt: number, has: (hash: string) => boolean): Set<string> {
    const [first] = pageTimes;
    return getHashes(purchases.filter(({isCertain, at, marketHash}) => isCertain && at >= first! && at <= savedAt && has(getPlainHash(marketHash))));
}

/** The saved items with what was bought since. The pictures notice a card that was traded for another one. */
function fromItems(row: BadgeRow, items: InventoryItem[], itemsAt: number, purchases: Purchase[], pageTimes: number[]): FoundCards|null {
    const owned = new Set(items.map(({hash}) => getPlainHash(hash)));
    const icons = new Set(items.map(({icon}) => icon));
    const changesAt = showsAll(row) ? Infinity : itemsAt + CardsAge;
    const between = getBoughtBetween(purchases, pageTimes, itemsAt, hash => owned.has(hash));
    if (between.size > 0 && owned.size - between.size === row.collected) {
        const pictures = new Set(items.filter(({hash}) => !between.has(getPlainHash(hash))).map(({icon}) => icon));
        if (row.ownedIcons.every(icon => pictures.has(icon)) && !row.missingIcons.some(icon => pictures.has(icon))) {
            const all = new Set([...owned, ...getHashes(purchases.filter(({isCertain, at}) => isCertain && at > itemsAt))]);
            return {
                state: "certain",
                missing: Math.max(0, row.size - all.size),
                isNewer: true,
                isMissing: hash => !all.has(getPlainHash(hash)),
                hashes: null,
                changesAt
            };
        }
    }
    return tryAll(purchases.filter(({at}) => at > itemsAt), pageTimes, (before, after) => {
        const added = [...before].filter(hash => !owned.has(hash));
        const newer = [...after].filter(hash => !owned.has(hash) && !before.has(hash));
        const unknown = new Set(row.ownedIcons.filter(icon => !icons.has(icon))).size; // a bought card has no picture here
        if (owned.size + added.length !== row.collected || unknown > added.length || row.missingIcons.some(icon => icons.has(icon))) {
            return null;
        }
        const all = new Set([...owned, ...added, ...newer]);
        return {
            state: "certain",
            missing: Math.max(0, row.size - all.size),
            isNewer: newer.length > 0,
            isMissing: hash => !all.has(getPlainHash(hash)),
            hashes: null,
            changesAt
        };
    });
}

/** The badge page of this game, the last time it was open */
function fromVisit(row: BadgeRow, {at: visitedAt, size, missing}: BadgeVisit, purchases: Purchase[], pageTimes: number[]): FoundCards|null {
    if (size !== row.size) {
        return null;
    }
    const without = (cards: typeof missing, hashes: Set<string>) => cards.filter(({hash}) => !hashes.has(hash));
    const getResult = (cards: typeof missing, isNewer: boolean, changesAt: number): FoundCards => {
        const hashes = cards.map(({hash}) => hash);
        return {
            state: "certain",
            missing: hashes.length,
            isNewer,
            isMissing: hash => hashes.includes(getPlainHash(hash)),
            hashes,
            changesAt
        };
    };
    const later = purchases.filter(({at}) => at > visitedAt);
    const between = getBoughtBetween(purchases, pageTimes, visitedAt, hash => !missing.some(card => card.hash === hash));
    if (visitedAt > pageTimes[pageTimes.length - 1]! || (between.size > 0 && missing.length + between.size === row.size - row.collected)) {
        // Newer than this page, which can have an older number then
        const left = without(missing, getHashes(later.filter(({isCertain}) => isCertain)));
        return getResult(left, left.length < row.size - row.collected, Infinity);
    }
    return tryAll(later, pageTimes, (before, after) => {
        const cards = without(missing, before);
        const icons = cards.map(({icon}) => icon);
        if (cards.length !== row.size - row.collected
            || row.ownedIcons.some(icon => icons.includes(icon))
            || (!icons.includes(null) && row.missingIcons.some(icon => !icons.includes(icon)))) {
            return null;
        }
        const left = without(cards, after);
        return getResult(left, left.length < cards.length, showsAll(row) && !icons.includes(null) ? Infinity : visitedAt + CardsAge);
    });
}

/** From the newest thing that's saved and agrees with the page */
export default function findCards(row: BadgeRow, {items, itemsAt, visit, purchases, pageTimes}: CardSources, now: number): BadgeCards {
    const results = [
        {at: itemsAt, get: () => items && fromItems(row, items, itemsAt, purchases, pageTimes)},
        {at: visit?.at ?? 0, get: () => visit && fromVisit(row, visit, purchases, pageTimes)}
    ].sort((a, b) => b.at - a.at).flatMap(({at, get}) => {
        const result = get();
        return result ? [{...result, at}] : [];
    });
    const old = results[0];
    return results.find(({changesAt}) => changesAt > now)
        ?? (old ? {...old, state: "age", changesAt: Infinity} : { // only newer items or another visit change that
            state: "page",
            missing: row.size - row.collected,
            isNewer: false,
            isMissing: () => true,
            hashes: null,
            changesAt: Infinity,
            at: 0
        });
}
