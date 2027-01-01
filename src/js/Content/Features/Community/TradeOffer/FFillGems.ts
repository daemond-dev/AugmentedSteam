import self_ from "./FFillGems.svelte";
import type CTradeOffer from "@Content/Features/Community/TradeOffer/CTradeOffer";
import Feature from "@Content/Modules/Context/Feature";
import GemTransfers, {type GemTransfer} from "@Content/Modules/Market/GemTransfer";
import {MountTargetError} from "@Core/Errors/Errors";
import {mount} from "svelte";

/** Puts the gems in that were picked on the Booster Pack Creator page. tradeInventory.js does it, the user sends the offer. */
export default class FFillGems extends Feature<CTradeOffer> {

    private transfer: GemTransfer|null = null;

    override async isEnabled(): Promise<boolean> {
        this.transfer = await GemTransfers.take(new URL(location.href));
        return this.transfer !== null;
    }

    override async apply(): Promise<void> {
        const target = document.querySelector("#inventory_box")?.parentElement;
        if (!target) {
            throw new MountTargetError("#inventory_box");
        }
        mount(self_, {target, anchor: target.firstChild ?? undefined, props: {transfer: this.transfer!}});
    }
}
