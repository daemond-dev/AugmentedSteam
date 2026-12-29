import {__viewBadgeProgress} from "@Strings/_strings";
import {L} from "@Core/Localization/Localization";
import type CInventory from "@Content/Features/Community/Inventory/CInventory";
import Feature from "@Content/Modules/Context/Feature";
import DOMHelper from "@Content/Modules/DOM/DOMHelper";

/** Booster packs get the same link to the badge page that Steam has for cards */
export default class FBoosterBadgeLink extends Feature<CInventory> {

    override async isEnabled(): Promise<boolean> {
        return this.context.myInventory;
    }

    override async apply(): Promise<void> {
        DOMHelper.insertScript("scriptlets/Community/Inventory/boosterBadgeLink.js", {label: L(__viewBadgeProgress)});
    }
}
