import {isFoilHash} from "@Content/Modules/Market/GemTypeValues";
import type {TMarketSearchAsset} from "@Content/Modules/Market/MarketSearch";

/** By the name on the page. Names can be translated, the market hash never is. */
export default function findCardListing(assets: TMarketSearchAsset[]|null, name: string, isFoil: boolean): TMarketSearchAsset|null {
    // Later ones win, as before
    return assets?.filter(asset => isFoilHash(asset.strHash) === isFoil && [
        asset.asset_description.market_name,
        asset.asset_description.market_name.replace(/\s+\(.+\)/, "") // remove suffixes like (Trading Card) or (Foil)
    ].includes(name)).pop() ?? null;
}
