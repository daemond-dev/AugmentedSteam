import {getCardSuffix} from "@Content/Modules/Market/cardSuffix";
import {isFoilHash} from "@Content/Modules/Market/GemTypeValues";
import type {TMarketSearchAsset} from "@Content/Modules/Market/MarketSearch";

/** The suffix can be translated. Without one in the hash, parentheses that are in the hash too are part of the card's own name. */
function getPlainName({strHash, asset_description: {market_name}}: TMarketSearchAsset): string {
    return getCardSuffix(strHash) || !strHash.endsWith(")")
        ? market_name.replace(/\s+\([^()]*\)$/, "")
        : market_name;
}

/** By the name on the page. Names can be translated, the market hash never is. */
export default function findCardListing(assets: TMarketSearchAsset[]|null, name: string, isFoil: boolean): TMarketSearchAsset|null {
    const cards = assets?.filter(({strHash}) => isFoilHash(strHash) === isFoil) ?? [];
    // Later ones win, as before
    return cards.filter(asset => asset.asset_description.market_name === name).pop()
        ?? cards.filter(asset => getPlainName(asset) === name).pop()
        ?? null;
}
