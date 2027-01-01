
export enum ContextId {
    GiftsAndPasses = 1,
    CommunityItems = 6
}

export interface Asset {
    appid: number,
    contextid: string,
    assetid: string,
    classid: string,
    instanceid: string,
    amount: string
}

/*
 * Only partial description of actual object returned from Steam
 */
export interface Description {
    sealed?: boolean|number,
    sealed_type?: number, // 1 when it's listed on the market
    classid: string,
    instanceid: string
    icon_url: string,
    name: string,
    type: string,
    descriptions: Array<{
        value: string,
        type: string
    }>,
    actions?: Array<{
        link: string
    }>,
    owner_actions?: Array<{
        link: string
    }>,
    owner_descriptions?: Array<{
        value: string
    }>|string,
    market_hash_name: string,
    tradable: 0|1,
    marketable: 0|1,
    tags?: Array<{
        category: string,
        internal_name: string,
        localized_tag_name: string
    }>
}

export interface InventoryResponse {
    assets?: Asset[],
    descriptions?: Description[],
    success: number,
    more_items?: number,
    last_assetid?: string
}

export interface InventoryData {
    assets: Asset[],
    descriptions: Description[]
}

export interface InventoryAsset {
    id: string,
    amount: number,
    isTradable: boolean,
    tradableAt?: number|null, // only of trade locked copies, see getTradableAt. Missing in older saved items.
    isMarketable: boolean,
    hasGems?: boolean // whether Steam offers to turn this copy into gems, missing in older saved items
}

export interface InventoryItem {
    hash: string,
    name: string,
    appid: number, // the game it belongs to
    game: string,
    type: string, // "item_class_2", see ItemType
    typeName: string,
    isFoil: boolean,
    isEvent: boolean, // from a Steam sale, those have no booster packs and their badges have no highest level
    icon: string,
    gemAppid?: number|null, // needed to turn it into gems, null when that isn't possible, missing in older saved items
    assets: InventoryAsset[]
}

export const enum ItemType {
    TradingCard = "item_class_2",
    ProfileBackground = "item_class_3",
    Emoticon = "item_class_4",
    BoosterPack = "item_class_5",
    Consumable = "item_class_6",
    Gems = "item_class_7"
}

export interface InventorySummary {
    steamId: string,
    loadedAt: number,
    startedAt?: number, // of the load. What was bought after that can be missing. Not saved by older versions.
    items: InventoryItem[],
    assetCount?: number // of all items in Steam's reply, also those left out of the items here. Missing in older saved items.
}

export interface ItemCountsResponse {
    [hash: string]: number
}
