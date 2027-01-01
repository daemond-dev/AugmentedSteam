import type {InventoryItem} from "@Background/Modules/Inventory/_types";
import {LastZone} from "@Background/Modules/Inventory/tradeLock";
import Purchases, {type Purchase} from "@Content/Modules/Market/Purchases";
import LocalStorage from "@Core/Storage/LocalStorage";

const MaxChecks = 20;

/**
 * Puts the time Steam gives for the end of a lock next to the time of the purchase. That tells how long a lock takes and in which time zone
 * Steam writes it, no page says either. Only for items where it's clear which copy was bought when.
 */
export default async function checkLockTimes(steamId: string, items: InventoryItem[], startedAt: number): Promise<void> {
    const purchases: Map<string, Purchase[]> = new Map();
    for (const purchase of await Purchases.get(steamId)) {
        purchases.set(purchase.marketHash, [...purchases.get(purchase.marketHash) ?? [], purchase]);
    }
    const saved = await LocalStorage.get("trade_lock_checks") ?? [];
    const checks = [...saved];
    for (const item of items) {
        const bought = purchases.get(item.hash);
        const locked = item.assets.filter(({isTradable}) => !isTradable);
        if (!bought || bought.some(({at, isCertain}) => !isCertain || at >= startedAt)
            || locked.some(({tradableAt}) => typeof tradableAt !== "number")
            || locked.reduce((sum, {amount}) => sum + amount, 0) !== bought.reduce((sum, {copies}) => sum + copies, 0)) {
            continue;
        }
        // One at a time, the first one bought is free first
        const times = locked.flatMap(({tradableAt, amount}) => Array<number>(amount).fill(tradableAt! - LastZone)).sort((a, b) => a - b);
        for (const [i, boughtAt] of bought.flatMap(({at, copies}) => Array<number>(copies).fill(at)).entries()) {
            if (!checks.some(check => check.boughtAt === boughtAt)) {
                checks.push({boughtAt, steamTime: times[i]!});
            }
        }
    }
    if (checks.length > saved.length) {
        await LocalStorage.set("trade_lock_checks", checks.slice(-MaxChecks));
    }
}
