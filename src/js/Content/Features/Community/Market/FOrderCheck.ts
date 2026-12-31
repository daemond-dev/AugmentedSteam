import {mount, unmount} from "svelte";
import Feature from "@Content/Modules/Context/Feature";
import SelectorMap from "@Content/SelectorMap";
import type CMarket from "@Content/Features/Community/Market/CMarket";
import {MarketPage} from "@Content/Features/Community/Market/CMarket";
import OrderChecks from "@Content/Features/Community/Market/Components/OrderChecks.svelte";
import Settings from "@Core/Storage/Settings.svelte";

const TabsTimeout = 3000;

/** What's worth knowing about the user's buy orders, above Steam's own list of them */
export default class FOrderCheck extends Feature<CMarket> {

    #mounted: OrderChecks|null = null;
    #isBelowTabs: boolean = false;
    #waitUntil: number|null = null; // for the tabs, React can draw them after the header

    override async isEnabled(): Promise<boolean> {
        return Settings.misc_community;
    }

    override async apply(): Promise<void> {
        if (!this.context.user.isSignedIn) {
            this.message("Not signed in");
            return;
        }
        this.context.onPageUpdate.subscribe(() => this.#update(), true);
    }

    #update(): void {
        const isListed = this.context.currentPage === MarketPage.BuyOrders;
        const tabs = isListed ? document.querySelector(SelectorMap.market.ordersTabs) : null;
        if (isListed && this.#mounted?.isConnected() && (this.#isBelowTabs || !tabs)) {
            return;
        }
        if (this.#mounted) {
            unmount(this.#mounted);
            this.#mounted = null;
        }
        if (!isListed) {
            this.#waitUntil = null;
            return;
        }

        if (!tabs) {
            if (this.#waitUntil === null) {
                this.#waitUntil = Date.now() + TabsTimeout;
                setTimeout(() => this.#update(), TabsTimeout + 50);
            }
            if (Date.now() < this.#waitUntil) {
                return;
            }
        }
        const above = tabs ?? document.querySelector(SelectorMap.market.header);
        if (!above) {
            this.message("No place for it yet");
            return;
        }
        this.#isBelowTabs = tabs !== null;
        this.#mounted = mount(OrderChecks, {
            target: above.parentElement!,
            anchor: above.nextSibling ?? undefined,
            props: {steamId: this.context.user.steamId}
        }) as OrderChecks;
        this.message("Mounted");
    }
}
