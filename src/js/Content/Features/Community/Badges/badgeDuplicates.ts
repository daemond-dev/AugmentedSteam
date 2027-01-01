import type {InventoryItem} from "@Background/Modules/Inventory/_types";
import {getPlainHash} from "@Content/Modules/Community/BadgeVisits";
import {formatAge, isOld, ListAge} from "@Content/Modules/Market/age";
import type {Purchase} from "@Content/Modules/Market/Purchases";

export interface DuplicateSources {
    items: InventoryItem[], // the cards for this badge the user has
    itemsAt: number, // when their load started
    itemsEndAt: number, // and when it was done
    changedAt: number, // when the user last accepted a trade or made a booster pack
    purchases: Purchase[], // of cards for this badge
    collected: number|null, // as the page shows it, null when it doesn't say
    pageAt: number, // when Steam made the page
    craftedAt: number // when a higher level of the badge was first seen
}

export interface BadgeDuplicates {
    count: number, // copies besides the first one of each card
    text: string,
    shortText: string
}

/** Copies of the same card, from the saved items and what was bought since. Null when there are none, or when those items are outdated. */
export default function getDuplicates({items, itemsAt, itemsEndAt, changedAt, purchases, collected, pageAt, craftedAt}: DuplicateSources, now: number): BadgeDuplicates|null {
    if (craftedAt > itemsAt) {
        return null; // a copy of each card went into the badge
    }
    const copies: Map<string, number> = new Map();
    const add = (hash: string, amount: number) => copies.set(getPlainHash(hash), (copies.get(getPlainHash(hash)) ?? 0) + amount);
    for (const {hash, assets} of items) {
        add(hash, assets.reduce((sum, {amount}) => sum + amount, 0));
    }
    const saved = copies.size;
    for (const {marketHash, copies: bought, since, isCertain} of purchases) {
        // Without "since" the items can have these copies already, like the ones an order bought before it was canceled
        if (isCertain && since !== undefined && since > itemsEndAt) {
            add(marketHash, bought);
        }
    }
    // A page from before the items can't tell whether they're right. What was bought can be from before or after the page.
    if (collected !== null && pageAt > itemsAt && (collected < saved || collected > copies.size)) {
        return null;
    }
    const count = Array.from(copies.values()).reduce((sum, amount) => sum + Math.max(0, amount - 1), 0);
    if (count === 0) {
        return null;
    }
    const shortText = `${count} ${count === 1 ? "duplicate" : "duplicates"}`;
    return {count, shortText, text: changedAt > itemsAt || isOld(itemsAt, now, ListAge) ? `${shortText}, checked ${formatAge(itemsAt, now)}` : shortText};
}
