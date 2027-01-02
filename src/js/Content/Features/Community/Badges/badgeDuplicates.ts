import type {InventoryItem} from "@Background/Modules/Inventory/_types";
import {isTradeLocked} from "@Background/Modules/Inventory/tradeLock";
import {getPlainHash} from "@Content/Modules/Community/BadgeVisits";
import {formatAge, isOld, ListAge} from "@Content/Modules/Market/age";
import {LockAge, type Purchase} from "@Content/Modules/Market/Purchases";

export interface DuplicateSources {
    items: InventoryItem[], // the cards for this badge the user has
    itemsAt: number, // when their load started
    itemsEndAt: number, // and when it was done
    changedAt: number, // when the user last accepted a trade or made a booster pack
    purchases: Purchase[], // of cards for this badge
    collected: number|null, // as the page shows it, null when it doesn't say
    pageAt: number, // when Steam made the page
    craftedAt: number, // when a higher level of the badge was first seen
    size: number|null, // of the set, when the level after the next one can be made. Null when it can't.
}

export interface BadgeDuplicates {
    count: number, // copies besides the first one of each card
    free: number, // the ones that aren't locked
    text: string,
    shortText: string
}

/** Copies of the same card, from the saved items and what was bought since. Null when there are none, or when those items are outdated. */
export default function getDuplicates({items, itemsAt, itemsEndAt, changedAt, purchases, collected, pageAt, craftedAt, size}: DuplicateSources, now: number): BadgeDuplicates|null {
    if (craftedAt > itemsAt) {
        return null; // a copy of each card went into the badge
    }
    const copies: Map<string, {all: number, locked: number}> = new Map();
    const add = (marketHash: string, amount: number, isLocked: boolean) => {
        const hash = getPlainHash(marketHash);
        const {all, locked} = copies.get(hash) ?? {all: 0, locked: 0};
        copies.set(hash, {all: all + amount, locked: locked + (isLocked ? amount : 0)});
    };
    for (const {hash, assets} of items) {
        for (const asset of assets) {
            add(hash, asset.amount, isTradeLocked(asset, now));
        }
    }
    const saved = copies.size;
    for (const {marketHash, copies: bought, at, since, isCertain} of purchases) {
        // Without "since" the items can have these copies already, like the ones an order bought before it was canceled
        if (isCertain && since !== undefined && since > itemsEndAt) {
            add(marketHash, bought, at + LockAge > now);
        }
    }
    // A page from before the items can't tell whether they're right. What was bought can be from before or after the page.
    if (collected !== null && pageAt > itemsAt && (collected < saved || collected > copies.size)) {
        return null;
    }
    const extras = Array.from(copies.values(), ({all, locked}) => ({extra: Math.max(0, all - 1), locked}));
    const count = extras.reduce((sum, {extra}) => sum + extra, 0);
    if (count === 0) {
        return null;
    }
    // As if a free copy is the one that's kept
    const locked = extras.reduce((sum, {extra, locked}) => sum + Math.min(extra, locked), 0);
    const shortText = `${count} ${count === 1 ? "duplicate" : "duplicates"}${locked > 0 ? `, ${locked} locked` : ""}`;
    const different = extras.filter(({extra}) => extra > 0).length;
    const level = size === null ? "" : ` · ${Math.min(different, size)} of ${size} cards for another level`;
    const age = changedAt > itemsAt || isOld(itemsAt, now, ListAge) ? `, checked ${formatAge(itemsAt, now)}` : "";
    return {count, free: count - locked, shortText, text: `${shortText}${age}${level}`};
}
