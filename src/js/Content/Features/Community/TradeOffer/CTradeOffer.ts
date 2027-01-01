import Context from "../../../Modules/Context/Context";
import {bootstrap, EBootstrapMode, features} from "@Content/bootstrap";
import FMyTradeOffersLink from "@Content/Features/Community/TradeOffer/FMyTradeOffersLink";
import FCountTradeItems from "@Content/Features/Community/TradeOffer/FCountTradeItems";
import FAcceptedOffer from "@Content/Features/Community/TradeOffer/FAcceptedOffer";
import FFillGems from "@Content/Features/Community/TradeOffer/FFillGems";
import GemTransfers from "@Content/Modules/Market/GemTransfer";
import FTradeInventory from "@Content/Features/Community/TradeOffer/FTradeInventory";

export default class CTradeOffer extends Context {}

/**
 * @contentScript
 * @match *://steamcommunity.com/tradeoffer/*
 */
export async function run(): Promise<void> {
    const params = await bootstrap({mode: EBootstrapMode.LegacyHeadless});
    const context = new CTradeOffer(params);

    const isErrorPage = document.querySelector(".error_page_links") !== null;
    if (isErrorPage) {
        await GemTransfers.checkLinkAgain(new URL(location.href)).catch(e => console.error(e));
    }

    await features(context, [
        ...(isErrorPage
            ? [FMyTradeOffersLink]
            : [FCountTradeItems, FTradeInventory, FFillGems, FAcceptedOffer])
        ]
    );
}
