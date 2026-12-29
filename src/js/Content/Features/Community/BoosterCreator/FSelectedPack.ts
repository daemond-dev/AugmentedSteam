import {mount} from "svelte";
import self_ from "./FSelectedPack.svelte";
import type CBoosterCreator from "@Content/Features/Community/BoosterCreator/CBoosterCreator";
import type {BoosterData} from "@Content/Features/Community/BoosterCreator/FShowGemsCost";
import {getPacks} from "@Content/Features/Community/BoosterCreator/packList";
import SteamFacade from "@Content/Facades/SteamFacade";
import Feature from "@Content/Modules/Context/Feature";
import {MountTargetError} from "@Core/Errors/Errors";
import Settings from "@Core/Storage/Settings.svelte";

/** Shows what the pack picked in Steam's form sells for */
export default class FSelectedPack extends Feature<CBoosterCreator> {

    override async isEnabled(): Promise<boolean> {
        return Settings.misc_community;
    }

    override async apply(): Promise<void> {
        const data = (await SteamFacade.global<{sm_rgBoosterData: BoosterData}>("CBoosterCreatorPage"))?.sm_rgBoosterData;
        if (!data) {
            throw new Error("Booster data not found");
        }

        const booster = document.querySelector("#booster_game_selector_booster");
        if (!booster?.parentElement) {
            throw new MountTargetError();
        }
        mount(self_, {
            target: booster.parentElement,
            anchor: booster.nextSibling ?? undefined,
            props: {packs: getPacks(data), country: this.context.user.storeCountry}
        });
    }
}
