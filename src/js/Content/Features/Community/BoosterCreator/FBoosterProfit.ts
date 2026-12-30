import {mount} from "svelte";
import self_ from "./FBoosterProfit.svelte";
import type CBoosterCreator from "@Content/Features/Community/BoosterCreator/CBoosterCreator";
import type {BoosterData} from "@Content/Features/Community/BoosterCreator/FShowGemsCost";
import {getPacks} from "@Content/Features/Community/BoosterCreator/packList";
import SteamFacade from "@Content/Facades/SteamFacade";
import Feature from "@Content/Modules/Context/Feature";
import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
import CardSets from "@Content/Modules/Market/CardSets";
import CraftableGames from "@Content/Modules/Market/CraftableGames";
import {GemsPerSet} from "@Content/Modules/Market/GemCosts";
import {hasKnownFees} from "@Content/Modules/Market/profit";
import {MountTargetError} from "@Core/Errors/Errors";
import Settings from "@Core/Storage/Settings.svelte";

/** Lists which booster packs are worth more than their gems. Making them stays in Steam's own form. */
export default class FBoosterProfit extends Feature<CBoosterCreator> {

    override async isEnabled(): Promise<boolean> {
        return Settings.misc_community;
    }

    override async apply(): Promise<void> {
        const data = (await SteamFacade.global<{sm_rgBoosterData: BoosterData}>("CBoosterCreatorPage"))?.sm_rgBoosterData;
        if (!data) {
            throw new Error("Booster data not found");
        }

        const packs = getPacks(data);
        const sizes: Map<number, number> = new Map();
        for (const {appid, gems} of packs) {
            const size = Math.round(GemsPerSet / gems);
            if (Math.round(GemsPerSet / size) === gems) {
                sizes.set(appid, size);
            }
        }
        await CardSets.saveFromBadges(sizes).catch(e => console.error(e));

        // Badge pages don't say which packs can be crafted
        if (this.context.user.isSignedIn) {
            await CraftableGames.save(this.context.user.steamId, packs.map(({appid}) => appid))
                .catch(e => console.error(e));
        }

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
        mount(self_, {target: area.parentElement, anchor: area.nextSibling ?? undefined, props: {packs, country: this.context.user.storeCountry}});
    }
}
