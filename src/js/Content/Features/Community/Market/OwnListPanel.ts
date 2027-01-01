import {unmount} from "svelte";
import type CMarket from "@Content/Features/Community/Market/CMarket";
import type {MarketPage} from "@Content/Features/Community/Market/CMarket";
import SelectorMap from "@Content/SelectorMap";

const TabsTimeout = 3000;

export interface Panel {
    isConnected(): boolean
}

/** Keeps a panel between the tabs and Steam's own list on one of the pages with the user's listings or orders */
export default class OwnListPanel<T extends Panel> {

    #mounted: T|null = null;
    #isBelowTabs: boolean = false;
    #waitUntil: number|null = null; // for the tabs, React can draw them after the header

    constructor(
        private readonly context: CMarket,
        private readonly page: MarketPage,
        private readonly mount: (place: {target: Element, anchor?: Node}) => T
    ) {}

    get panel(): T|null {
        return this.#mounted;
    }

    update(): void {
        const isListed = this.context.currentPage === this.page;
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
                setTimeout(() => this.update(), TabsTimeout + 50);
            }
            if (Date.now() < this.#waitUntil) {
                return;
            }
        }
        const above = tabs ?? document.querySelector(SelectorMap.market.header);
        if (!above) {
            return;
        }
        this.#isBelowTabs = tabs !== null;
        this.#mounted = this.mount({target: above.parentElement!, anchor: above.nextSibling ?? undefined});
    }
}
