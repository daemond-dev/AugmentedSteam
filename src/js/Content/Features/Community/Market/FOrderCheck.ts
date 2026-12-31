import {mount, unmount} from "svelte";
import Feature from "@Content/Modules/Context/Feature";
import SelectorMap from "@Content/SelectorMap";
import type CMarket from "@Content/Features/Community/Market/CMarket";
import {MarketPage} from "@Content/Features/Community/Market/CMarket";
import OrderChecks from "@Content/Features/Community/Market/Components/OrderChecks.svelte";
import Settings from "@Core/Storage/Settings.svelte";

/** What's worth knowing about the user's buy orders, above Steam's own list of them */
export default class FOrderCheck extends Feature<CMarket> {

    #mounted: OrderChecks|null = null;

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
        if (isListed && this.#mounted?.isConnected()) {
            return;
        }
        if (this.#mounted) {
            unmount(this.#mounted);
            this.#mounted = null;
        }
        if (!isListed) {
            return;
        }

        const above = document.querySelector(SelectorMap.market.ordersTabs) ?? document.querySelector(SelectorMap.market.header);
        if (!above) {
            this.message("No place for it yet");
            return;
        }
        this.#mounted = mount(OrderChecks, {
            target: above.parentElement!,
            anchor: above.nextSibling ?? undefined,
            props: {steamId: this.context.user.steamId}
        }) as OrderChecks;
        this.message("Mounted");
    }
}
