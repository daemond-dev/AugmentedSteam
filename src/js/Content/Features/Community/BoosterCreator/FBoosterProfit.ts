import {mount} from "svelte";
import self_ from "./FBoosterProfit.svelte";
import type CBoosterCreator from "@Content/Features/Community/BoosterCreator/CBoosterCreator";
import type {BoosterData} from "@Content/Features/Community/BoosterCreator/FShowGemsCost";
import type {Pack} from "@Content/Features/Community/BoosterCreator/packList";
import SteamFacade from "@Content/Facades/SteamFacade";
import Feature from "@Content/Modules/Context/Feature";
import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
import CardSets from "@Content/Modules/Market/CardSets";
import {GemsPerSet} from "@Content/Modules/Market/GemCosts";
import {hasKnownFees} from "@Content/Modules/Market/profit";
import {MountTargetError} from "@Core/Errors/Errors";
import Settings from "@Core/Storage/Settings.svelte";

/** Lists which booster packs are worth more than their gems. Making them stays in Steam's own form. */
export default class FBoosterProfit extends Feature<CBoosterCreator> {

    override async isEnabled(): Promise<boolean> {
        return Settings.misc_community;
    }

    /** Steam puts the names on the page as HTML */
    #decode(name: string): string {
        return name.includes("&")
            ? new DOMParser().parseFromString(name, "text/html").body.textContent ?? name
            : name;
    }

    override async apply(): Promise<void> {
        const data = (await SteamFacade.global<{sm_rgBoosterData: BoosterData}>("CBoosterCreatorPage"))?.sm_rgBoosterData;
        if (!data) {
            throw new Error("Booster data not found");
        }

        const packs: Pack[] = [];
        const sizes: Map<number, number> = new Map();
        for (const {appid, name, price, unavailable, available_at_time} of Object.values(data)) {
            const gems = Number(price);
            if (!(gems > 0)) {
                continue;
            }
            packs.push({appid, name: this.#decode(name), gems, availableAt: unavailable ? available_at_time ?? "" : null});

            const size = Math.round(GemsPerSet / gems);
            if (Math.round(GemsPerSet / size) === gems) {
                sizes.set(appid, size);
            }
        }
        await CardSets.saveFromBadges(sizes).catch(e => console.error(e));

        if (packs.length === 0) {
            this.message("No booster packs to list");
            return;
        }
        if (!hasKnownFees(CurrencyManager.storeCurrency)) {
            this.message("Fees aren't known for currencies without decimals");
            return;
        }

        const area = document.querySelector(".booster_creator_area");
        if (!area?.parentElement) {
            throw new MountTargetError();
        }
        mount(self_, {target: area.parentElement, anchor: area.nextSibling ?? undefined, props: {packs}});
    }
}
