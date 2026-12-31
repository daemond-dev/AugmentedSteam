import FInventoryGoTo from "./FInventoryGoTo";
import FBoosterBadgeLink from "./FBoosterBadgeLink";
import CommunityUtils from "@Content/Modules/Community/CommunityUtils";
import InventoryApiFacade from "@Content/Facades/InventoryApiFacade";
import DOMHelper from "@Content/Modules/DOM/DOMHelper";
import ASEventHandler from "@Content/Modules/Events/ASEventHandler";
import Context, {type ContextParams} from "@Content/Modules/Context/Context";
import FInventoryFeatures from "@Content/Features/Community/Inventory/FInventoryFeatures";
import FManageItems from "@Content/Features/Community/Inventory/ManageItems/FManageItems";
import {bootstrapLegacy, features} from "@Content/bootstrap";
import commonFeatures from "@Content/Features/Common/_commonFeatures";

export interface MarketInfo {
    view: number,
    sessionId: string,
    marketAllowed: boolean,
    country: string,
    assetId: string,
    contextId: number,
    globalId: number,
    walletCurrency: number,
    marketable: boolean,
    hashName: string,
    publisherFee: string,
    restriction: boolean,
    appid: number,
    itemType: string,
    hasGooOption: boolean
}

export default class CInventory extends Context {

    public readonly myInventory: boolean = false;
    public readonly onMarketInfo: ASEventHandler<MarketInfo|null> = new ASEventHandler<MarketInfo|null>();

    constructor(params: ContextParams, hasFeatures: boolean) {
        super(params);

        if (!hasFeatures) {
            return;
        }

        this.myInventory = CommunityUtils.userIsOwner(this.user);

        // @ts-ignore
        document.addEventListener("as_marketInfo", (e: CustomEvent<MarketInfo|null>) => {
            this.onMarketInfo.dispatch(e.detail);
        });

        const {user} = this;
        if (this.myInventory && user.isSignedIn) {
            // Steam's buttons are in the panel of the selected item, so anything they sell or use up was selected first
            const hashes: Map<string, string> = new Map();
            this.onMarketInfo.subscribe(({data}) => {
                if (data?.globalId === 753 && data.contextId === 6) {
                    hashes.set(data.assetId, data.hashName);
                }
            });

            // @ts-ignore
            document.addEventListener("as_itemGone", (e: CustomEvent<string>) => {
                // The saved list of items still has it
                InventoryApiFacade.removeAsset(user.steamId, e.detail, hashes.get(e.detail)).catch(e => console.error(e));
            });
        }

        DOMHelper.insertScript("scriptlets/Community/Inventory/marketInfo.js");
    }
}


/**
 * @contentScript
 * @match *://steamcommunity.com/(id|profiles)/*\/inventory
 */
export async function run(): Promise<void> {
    const params = await bootstrapLegacy();

    // Don't apply features on empty or private inventories
    const hasFeatures = document.getElementById("no_inventories") === null;

    const context = new CInventory(params, hasFeatures);

    await features(context, [
        ...commonFeatures(),
        ...(hasFeatures ? [
            FInventoryGoTo,
            FInventoryFeatures,
            FBoosterBadgeLink,
            FManageItems
        ] : [])
    ]);
}
