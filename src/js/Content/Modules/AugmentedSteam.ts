import AugmentedSteamMenu from "@Content/Modules/Widgets/AugmentedSteam/AugmentedSteamMenu.svelte";
import CacheApiFacade from "@Content/Facades/CacheApiFacade";
import type UserInterface from "@Content/Modules/User/UserInterface";
import DynamicStore from "@Content/Modules/Data/DynamicStore";
import LocalStorage from "@Core/Storage/LocalStorage";
import {OrdersLock} from "@Content/Modules/Market/keepOrdersOfOthers";
import {mount} from "svelte";
import SelectorMap from "@Content/SelectorMap";

export default class AugmentedSteam {

    readonly #user: UserInterface;

    constructor(
        user: UserInterface
    ) {
        this.#user = user;
    }

    #addMenu(): void {
        const target = document.querySelector(SelectorMap.global.menuTarget);

        if (!target) {
            console.error("Failed to mount menu");
            return;
        }

        mount(AugmentedSteamMenu, {
            target,
            anchor: target.firstElementChild!,
            props: {
                user: this.#user
            }
        });
    }

    /** Has to be done before anything is saved for the new user */
    async clearCacheOfOtherUser(): Promise<void> {
        const userId = this.#user.steamId ?? "0";
        const cachedUser = await LocalStorage.get("cachedUser");

        if (cachedUser !== userId) {
            console.log(`Clear cache, old: ${cachedUser}, new: ${userId}`);
            // What's saved as `login` can still be the last account, React pages don't change it
            // A tab of the last account can be about to save its buy orders
            await navigator.locks.request(OrdersLock, async () => {
                await CacheApiFacade.clearCache(false, this.#user.isSignedIn ? this.#user.steamId : null);
                await LocalStorage.set("cachedUser", userId);
            });
        }
    }

    build(): void {
        this.#addMenu();

        if (this.#user.isSignedIn) {
            // TODO probably doesn't used on React pages?
            DynamicStore.invalidateCacheHandler();
        }
    }
}
