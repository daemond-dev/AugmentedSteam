import AppId from "@Content/Modules/GameId/AppId";
import Context, {type ContextParams} from "@Content/Modules/Context/Context";
import {bootstrapLegacy, features} from "@Content/bootstrap";
import commonFeatures from "@Content/Features/Common/_commonFeatures";
import FCardExchangeLinks from "@Content/Features/Community/GameCard/FCardExchangeLinks";
import FCardMarketLinks from "@Content/Features/Community/GameCard/FCardMarketLinks";
import FCardExtraLinks from "@Content/Features/Community/GameCard/FCardExtraLinks";
import BadgeLevels from "@Content/Modules/Community/BadgeLevels";
import CommunityUtils from "@Content/Modules/Community/CommunityUtils";
import {SaleAppids} from "@Content/Modules/Market/CardSets";

export default class CGameCard extends Context {

    public readonly appid: number;
    public readonly isFoil: boolean;
    public readonly saleAppids: readonly number[];

    constructor(params: ContextParams) {
        super(params);

        this.appid = AppId.fromGameCardUrl(window.location.pathname)!;
        this.isFoil = new URLSearchParams(window.location.search).get("border") === "1";

        this.saleAppids = SaleAppids;
    }
}


/**
 * @contentScript
 * @match *://steamcommunity.com/(id|profiles)/*\/gamecards/*
 */
export async function run(): Promise<void> {
    const params = await bootstrapLegacy();
    const context = new CGameCard(params);

    if (CommunityUtils.userIsOwner(context.user)) {
        BadgeLevels.saveFromGamePage(document, context.user.steamId, context.appid, context.isFoil)
            .catch(e => console.error(e));
    }

    await features(context, [
        ...commonFeatures(),
        FCardExchangeLinks,
        FCardMarketLinks,
        FCardExtraLinks,
    ]);
}
