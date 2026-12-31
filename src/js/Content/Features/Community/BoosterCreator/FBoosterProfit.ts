import {mount} from "svelte";
import self_ from "./FBoosterProfit.svelte";
import type CBoosterCreator from "@Content/Features/Community/BoosterCreator/CBoosterCreator";
import type {BoosterData} from "@Content/Features/Community/BoosterCreator/FShowGemsCost";
import {getPacks, mergePacks} from "@Content/Features/Community/BoosterCreator/packList";
import SteamFacade from "@Content/Facades/SteamFacade";
import Feature from "@Content/Modules/Context/Feature";
import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
import CardSets from "@Content/Modules/Market/CardSets";
import CraftablePacks, {getAccountName, type CraftAccount} from "@Content/Modules/Market/CraftablePacks";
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

        const own = getPacks(data);
        const sizes: Map<number, number> = new Map();
        for (const {appid, gems} of own) {
            const size = Math.round(GemsPerSet / gems);
            if (Math.round(GemsPerSet / size) === gems) {
                sizes.set(appid, size);
            }
        }
        await CardSets.saveFromBadges(sizes).catch(e => console.error(e));

        // Badge pages don't say which packs can be crafted, and Steam doesn't know about the user's other accounts
        const {user} = this.context;
        let name = getAccountName();
        let others: CraftAccount[] = [];
        if (user.isSignedIn) {
            try {
                name = await CraftablePacks.save(user.steamId, name, own);
                others = await CraftablePacks.getOthers(user.steamId);
            } catch (e) {
                console.error(e); // the list works without them
            }
        }

        const packs = mergePacks(own, others);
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
        mount(self_, {target: area.parentElement, anchor: area.nextSibling ?? undefined, props: {
            packs,
            steamId: user.isSignedIn ? user.steamId : null,
            // Steam's form changes these when a pack is made, so they're read again every time
            getGems: async () => {
                const [tradable, untradable] = (await Promise.all([
                    SteamFacade.global<number|undefined>("CBoosterCreatorPage.sm_flUserTradableGooAmount"),
                    SteamFacade.global<number|undefined>("CBoosterCreatorPage.sm_flUserUntradableGooAmount")
                ])).map(amount => typeof amount === "number" ? Math.floor(amount) : NaN) as [number, number];
                return Number.isFinite(tradable) && Number.isFinite(untradable) ? {tradable, untradable} : null;
            },
            accounts: others.length > 0 ? [{steamId: user.steamId, name}, ...others.map(({steamId, name}) => ({steamId, name}))] : []
        }});
    }
}
