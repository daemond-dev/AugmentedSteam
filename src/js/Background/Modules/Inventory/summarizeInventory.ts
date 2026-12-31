import type {Description, InventoryData, InventoryItem} from "@Background/Modules/Inventory/_types";
import {getTradableAt} from "@Background/Modules/Inventory/tradeLock";

function getTag(description: Description, category: string) {
    return description.tags?.find(tag => tag.category === category);
}

/** Steam's own "Turn into Gems" link, GetGooValue('%contextid%', '%assetid%', appid, item type, border color) */
function getGemAppid(description: Description): number|null {
    for (const {link} of description.owner_actions ?? []) {
        const m = link.match(/GetGooValue\(\s*'?[^,]+'?\s*,\s*'?[^,]+'?\s*,\s*'?(\d+)/);
        if (m) {
            return Number(m[1]);
        }
    }
    return null;
}

function createItem(description: Description): InventoryItem {
    const game = getTag(description, "Game");
    const type = getTag(description, "item_class");
    const hash = description.market_hash_name;

    return {
        hash,
        name: description.name,
        appid: Number(game?.internal_name.replace("app_", "") ?? hash.match(/^\d+/)?.[0] ?? 0),
        game: game?.localized_tag_name ?? "Steam",
        type: type?.internal_name ?? "",
        typeName: type?.localized_tag_name ?? "Other",
        isFoil: getTag(description, "cardborder")?.internal_name === "cardborder_1",
        isEvent: Boolean(getTag(description, "Event")),
        icon: description.icon_url,
        gemAppid: null,
        assets: []
    };
}

/** Up for sale on the market. Steam's own inventory page marks these. */
function isListed({sealed, sealed_type}: Description): boolean {
    return Boolean(sealed) && Number(sealed_type) === 1;
}

/** Copies by market hash */
export function getListedItems({assets, descriptions}: InventoryData): Record<string, number> {
    const hashes = new Map(descriptions.filter(isListed).map(d => [`${d.classid}_${d.instanceid}`, d.market_hash_name]));
    const items: Record<string, number> = {};
    for (const {classid, instanceid, amount} of assets) {
        const hash = hashes.get(`${classid}_${instanceid}`);
        if (hash) {
            items[hash] = (items[hash] ?? 0) + (Number(amount) || 1);
        }
    }
    return items;
}

/** Steam sends about 1.5 kB per item. This keeps what's needed, with copies of the same item together. */
export default function summarizeInventory({assets, descriptions}: InventoryData, now: number = Date.now()): InventoryItem[] {
    const descriptionByClass = new Map(descriptions.map(d => [`${d.classid}_${d.instanceid}`, d]));

    // Copies that can't be sold or traded have a description of their own, but the same hash
    const items: Map<string, InventoryItem> = new Map();
    for (const asset of assets) {
        const description = descriptionByClass.get(`${asset.classid}_${asset.instanceid}`);
        if (!description?.market_hash_name) {
            continue;
        }
        if (isListed(description)) { // it can't be sold again or turned into gems
            continue;
        }

        let item = items.get(description.market_hash_name);
        if (!item) {
            item = createItem(description);
            items.set(item.hash, item);
        }
        const gemAppid = getGemAppid(description);
        item.gemAppid ??= gemAppid;
        item.assets.push({
            id: asset.assetid,
            amount: Number(asset.amount) || 1,
            isTradable: Boolean(description.tradable),
            ...(description.tradable ? {} : {tradableAt: getTradableAt(description, now)}), // few have one, so the others don't carry it
            isMarketable: Boolean(description.marketable),
            hasGems: gemAppid !== null
        });
    }
    return Array.from(items.values());
}
