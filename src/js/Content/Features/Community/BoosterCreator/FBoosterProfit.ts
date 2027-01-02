import {mount} from "svelte";
import SendGems from "@Content/Features/Community/BoosterCreator/SendGems.svelte";
import self_ from "./FBoosterProfit.svelte";
import type CBoosterCreator from "@Content/Features/Community/BoosterCreator/CBoosterCreator";
import type {BoosterData} from "@Content/Features/Community/BoosterCreator/FShowGemsCost";
import {getPacks, PacksChanged, type Pack} from "@Content/Features/Community/BoosterCreator/packList";
import SteamFacade from "@Content/Facades/SteamFacade";
import Feature from "@Content/Modules/Context/Feature";
import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
import CardSets from "@Content/Modules/Market/CardSets";
import CraftablePacks, {getAccountName, type CraftAccount, type GemBalance} from "@Content/Modules/Market/CraftablePacks";
import GemTransfers from "@Content/Modules/Market/GemTransfer";
import {GemsPerSet} from "@Content/Modules/Market/GemCosts";
import ItemChanges from "@Content/Modules/Market/ItemChanges";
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

        let own = getPacks(data);
        let gems = await this.#getGems().catch(() => null);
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
                ({name, packs: own} = await CraftablePacks.save(user.steamId, name, own, gems));
                others = await CraftablePacks.getOthers(user.steamId);
                if (others.length > 0) {
                    GemTransfers.loadOwnLink(user.steamId).catch(e => console.error(e)); // only needed once another account sends something
                }
            } catch (e) {
                console.error(e); // the list works without them
            }
        }

        if (own.length === 0 && others.length === 0) {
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
        // About the gems named there
        const status = document.querySelector(".booster_creator_goostatus");
        if (others.length > 0 && status?.parentElement) {
            mount(SendGems, {
                target: status.parentElement,
                anchor: status.nextSibling ?? undefined,
                props: {accounts: [{steamId: user.steamId, name}, ...others.map(({steamId, name}) => ({steamId, name}))]}
            });
        }
        mount(self_, {target: area.parentElement, anchor: area.nextSibling ?? undefined, props: {
            own,
            others,
            steamId: user.isSignedIn ? user.steamId : null,
            // Steam's form changes these when a pack is made, so the gems are read again every time.
            // The packs only with other gems, the user can't make one without them.
            readPage: async (): Promise<{packs: Pack[], gems: GemBalance|null}> => {
                const current = await this.#getGems().catch(() => null);
                if (current && (current.tradable !== gems?.tradable || current.untradable !== gems.untradable)) {
                    gems = current;
                    const page = await SteamFacade.global<{sm_rgBoosterData: BoosterData}>("CBoosterCreatorPage");
                    const packs = getPacks(page.sm_rgBoosterData);
                    const before = new Map(own.map(({appid, availableAt}) => [appid, availableAt]));
                    if (user.isSignedIn && packs.some(({appid, availableAt}) => availableAt !== null && before.get(appid) === null)) {
                        await ItemChanges.add(user.steamId);
                    }
                    // The other account sees this at its next visit
                    own = user.isSignedIn ? (await CraftablePacks.save(user.steamId, name, packs, gems)).packs : packs;
                }
                return {packs: own, gems: current};
            },
            accounts: others.length > 0 ? [{steamId: user.steamId, name}, ...others.map(({steamId, name}) => ({steamId, name}))] : []
        }});

        const amount = document.querySelector(".booster_creator_goostatus .goovalue");
        if (amount) {
            new MutationObserver(() => window.dispatchEvent(new Event(PacksChanged))).observe(amount, {childList: true, characterData: true, subtree: true});
        }
    }

    async #getGems(): Promise<GemBalance|null> {
        const [tradable, untradable] = (await Promise.all([
            SteamFacade.global<number|undefined>("CBoosterCreatorPage.sm_flUserTradableGooAmount"),
            SteamFacade.global<number|undefined>("CBoosterCreatorPage.sm_flUserUntradableGooAmount")
        ])).map(amount => typeof amount === "number" ? Math.floor(amount) : NaN) as [number, number];
        return Number.isFinite(tradable) && Number.isFinite(untradable) ? {tradable, untradable} : null;
    }
}
