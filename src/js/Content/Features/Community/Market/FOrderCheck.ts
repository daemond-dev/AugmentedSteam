import {mount} from "svelte";
import Feature from "@Content/Modules/Context/Feature";
import type CMarket from "@Content/Features/Community/Market/CMarket";
import {MarketPage} from "@Content/Features/Community/Market/CMarket";
import OrderChecks from "@Content/Features/Community/Market/Components/OrderChecks.svelte";
import getOrderStatus from "@Content/Features/Community/Market/orderStatus";
import OwnListPanel, {type Panel} from "@Content/Features/Community/Market/OwnListPanel";
import {getOwnRows, setStatus} from "@Content/Features/Community/Market/ownRows";
import {getBookKey} from "@Content/Modules/Market/loadBooks";
import type {CheckedOrder} from "@Content/Modules/Market/orderCheck";
import Settings from "@Core/Storage/Settings.svelte";

/** What's worth knowing about the user's buy orders, above Steam's own list of them and in each of its rows */
export default class FOrderCheck extends Feature<CMarket> {

    #checked: Map<string, CheckedOrder>|null = null; // Steam allows one order for each item

    override async isEnabled(): Promise<boolean> {
        return Settings.misc_community;
    }

    override async apply(): Promise<void> {
        if (!this.context.user.isSignedIn) {
            this.message("Not signed in");
            return;
        }
        const panel = new OwnListPanel(this.context, MarketPage.BuyOrders, place => mount(OrderChecks, {
            ...place,
            props: {
                steamId: this.context.user.steamId,
                onchecked: (orders: CheckedOrder[]|null) => {
                    this.#checked = orders && new Map(orders.map(checked => [getBookKey(checked.order), checked]));
                    this.#mark();
                }
            }
        }) as unknown as Panel);
        this.context.onPageUpdate.subscribe(() => {
            panel.update();
            this.#mark();
        }, true);
    }

    /** React draws the rows again when it likes, so this runs after every change on the page */
    #mark(): void {
        if (this.context.currentPage !== MarketPage.BuyOrders || !this.#checked) {
            return;
        }
        const now = Date.now();
        for (const row of getOwnRows("buyorders")) {
            const checked = this.#checked.get(getBookKey(row)); // none for an order that was just cancelled
            setStatus(row, checked ? getOrderStatus(checked, now) : []);
        }
    }
}
