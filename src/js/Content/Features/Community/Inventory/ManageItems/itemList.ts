import {type InventoryItem, ItemType} from "@Background/Modules/Inventory/_types";
import {type BadgeLevelMap, getBadgeKey, MaxLevel} from "@Content/Modules/Community/BadgeLevels";

const MaxFoilLevel = 1;
const CommunityAppid = 753;

export type SortBy = "game"|"type"|"copies";

export interface ItemFilter {
    search: string,
    types: string[], // empty for all types
    foilOnly: boolean,
    tradableOnly: boolean,
    marketableOnly: boolean,
    moreAsGemsOnly?: boolean
}

export interface ListedItem {
    item: InventoryItem,
    copies: number
}

export interface Duplicate extends ListedItem {
    extra: number,
    /** Copies left after crafting the badge to its highest level, null when that doesn't apply to the item */
    extraAfterBadge: number|"unknown"|"outdated"|null
}

export interface ItemGroup<T extends ListedItem> {
    key: string,
    title: string,
    appid: number|null, // null when it's not a game, like Steam's own group with the gems
    items: T[]
}

export function countCopies(item: InventoryItem, {tradableOnly, marketableOnly}: Partial<ItemFilter> = {}): number {
    return item.assets.reduce((sum, asset) => (tradableOnly && !asset.isTradable) || (marketableOnly && !asset.isMarketable)
        ? sum
        : sum + asset.amount, 0);
}

/** Loose gems are one stack, however many there are */
export function countForTotal({item, copies}: ListedItem): number {
    return item.type === ItemType.Gems ? 1 : copies;
}

/** @param worthMoreAsGems Market hashes, needed for that filter */
export function filterItems(items: InventoryItem[], filter: ItemFilter, worthMoreAsGems?: ReadonlySet<string>): ListedItem[] {
    const search = filter.search.trim().toLowerCase();
    const types = getChosenTypes(getTypes(items), filter.types);
    const result: ListedItem[] = [];
    for (const item of items) {
        if ((types.length > 0 && !types.includes(item.type))
            || (filter.foilOnly && !item.isFoil)
            || (filter.moreAsGemsOnly && !worthMoreAsGems?.has(item.hash))
            || (search && !item.name.toLowerCase().includes(search) && !item.game.toLowerCase().includes(search))
        ) {
            continue;
        }

        const copies = countCopies(item, filter);
        if (copies > 0) {
            result.push({item, copies});
        }
    }
    return result;
}

/** Duplicates always count every copy, one that can't be sold still counts towards the badge */
export function findDuplicates(items: InventoryItem[], loadedAt: number, levels: BadgeLevelMap): Duplicate[] {
    const result: Duplicate[] = [];
    for (const item of items) {
        if (item.type === ItemType.Gems || item.type === ItemType.BoosterPack || item.type === ItemType.Consumable) {
            continue; // made to be used up
        }

        const copies = countCopies(item);
        const extra = copies - 1;

        let extraAfterBadge: Duplicate["extraAfterBadge"] = null;
        if (item.type === ItemType.TradingCard && !item.isEvent) {
            const badge = levels[getBadgeKey(item.appid, item.isFoil)];
            if (!badge) {
                extraAfterBadge = "unknown";
            } else if (badge.changedAt > loadedAt) {
                extraAfterBadge = "outdated"; // some of these copies were used to craft it
            } else {
                extraAfterBadge = Math.max(0, copies - Math.max(0, (item.isFoil ? MaxFoilLevel : MaxLevel) - badge.level));
            }
        }

        // A single card is extra too once its badge is at the highest level
        if (extra > 0 || (typeof extraAfterBadge === "number" && extraAfterBadge > 0)) {
            result.push({item, copies, extra, extraAfterBadge});
        }
    }
    return result;
}

/** The types among these, for the list to choose from */
export function getTypes(items: InventoryItem[]): Array<[type: string, name: string]> {
    return Array.from(new Map(items.map(({type, typeName}) => [type, typeName] as const)))
        .sort((a, b) => a[1].localeCompare(b[1]));
}

/** Without the ones that nothing has anymore. Empty for all types. */
export function getChosenTypes(types: ReadonlyArray<readonly [type: string, name: string]>, chosen: string[]): string[] {
    return chosen.filter(value => types.some(([type]) => type === value));
}

/** @param chosen Empty for all types */
export function filterTypes(duplicates: Duplicate[], chosen: string[]): Duplicate[] {
    const types = getChosenTypes(getTypes(duplicates.map(({item}) => item)), chosen);
    return types.length > 0 ? duplicates.filter(({item}) => types.includes(item.type)) : duplicates;
}

export function groupItems<T extends ListedItem>(items: T[], sortBy: SortBy): Array<ItemGroup<T>> {
    const byName = (a: T, b: T) => a.item.name.localeCompare(b.item.name);

    if (sortBy === "copies") {
        return items.length === 0 ? [] : [{
            key: "all",
            title: "",
            appid: null,
            items: [...items].sort((a, b) => countForTotal(b) - countForTotal(a) || byName(a, b))
        }];
    }

    const groups: Map<string, ItemGroup<T>> = new Map();
    for (const entry of items) {
        const {appid, game, type, typeName} = entry.item;
        const key = sortBy === "game" ? String(appid) : type;

        let group = groups.get(key);
        if (!group) {
            group = sortBy === "game"
                ? {key, title: game, appid: appid > 0 && appid !== CommunityAppid ? appid : null, items: []}
                : {key, title: typeName, appid: null, items: []};
            groups.set(key, group);
        }
        group.items.push(entry);
    }

    const sorted = Array.from(groups.values()).sort((a, b) => a.title.localeCompare(b.title));
    for (const group of sorted) {
        group.items.sort((a, b) => a.item.typeName.localeCompare(b.item.typeName) || byName(a, b));
    }
    return sorted;
}

/** Shows the first groups in full and cuts off the last one, thousands of tiles at once are slow */
export function limitGroups<T extends ListedItem>(groups: Array<ItemGroup<T>>, limit: number): Array<ItemGroup<T>> {
    const result: Array<ItemGroup<T>> = [];
    let left = limit;
    for (const group of groups) {
        if (left <= 0) {
            break;
        }
        result.push(group.items.length > left ? {...group, items: group.items.slice(0, left)} : group);
        left -= group.items.length;
    }
    return result;
}

export function getOwnedCards(items: InventoryItem[], appid: number): string[] {
    return items
        .filter(item => item.appid === appid && item.type === ItemType.TradingCard && !item.isFoil && !item.isEvent)
        .map(item => item.hash)
        .sort();
}

/** Games whose badge level isn't known. Single cards count too, they're extra when the badge is at the highest level. */
export function countUnknownLevels(items: InventoryItem[], levels: BadgeLevelMap): number {
    return new Set(items
        .filter(item => item.type === ItemType.TradingCard && !item.isEvent && !levels[getBadgeKey(item.appid, item.isFoil)])
        .map(({appid}) => appid)).size;
}
