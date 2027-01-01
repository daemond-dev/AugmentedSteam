import {unmount} from "svelte";
import Feature from "@Content/Modules/Context/Feature";
import dynamicNode from "@Content/Modules/DOM/DynamicNode";
import SelectorMap from "@Content/SelectorMap";
import type CMarket from "@Content/Features/Community/Market/CMarket";
import Settings from "@Core/Storage/Settings.svelte";

export interface Line {
    isConnected: () => boolean,
    update?: (props: any) => void // for lines that are refreshed, it keeps its place in the column
}

/** Something about the item, shown below Steam's buy button. Loaded once per item and put back when React replaces the column. */
export default abstract class FBuyColumnLine<Props extends Record<string, any>> extends Feature<CMarket> {

    #mounted: Line|null = null;
    #item: string|null = null;
    #load: symbol|null = null;
    #props: Props|null = null;
    #loading: Promise<void> = Promise.resolve();

    protected abstract mountLine(target: HTMLElement, props: Props): Line;

    protected abstract isSupported(): boolean;

    /**
     * @param isCurrent False once the user moved to a different item. Check it before sending another request
     * @returns null when there's nothing to show
     */
    protected abstract load(marketHash: string, isCurrent: () => boolean): Promise<Props|null>;

    /**
     * What can change while the page is open. Has to send nothing.
     * @param _props What's shown now, null when there was nothing to show
     */
    protected reload(marketHash: string, _props: Props|null, isCurrent: () => boolean): Promise<Props|null> {
        return this.load(marketHash, isCurrent);
    }

    override async isEnabled(): Promise<boolean> {
        return Settings.misc_community;
    }

    override async apply(): Promise<void> {
        this.context.onPageNav.subscribe(() => this.#onPageNav());
        this.context.onPageUpdate.subscribe(() => this.#onPageUpdate(), true);
    }

    #getBuyColumn(): HTMLElement|null {
        return document.querySelector<HTMLElement>(SelectorMap.market.listing.buyColumn);
    }

    #reset(): void {
        this.#item = null;
        this.#load = null;
        this.#props = null;
        if (this.#mounted) {
            unmount(this.#mounted);
            this.#mounted = null;
        }
    }

    async #onPageNav(): Promise<void> {
        const {marketHash} = this.context;
        if (!this.isSupported()) {
            this.message("Not for this item");
            this.#reset();
            return;
        }

        if (this.#item === marketHash) {
            return; // already loading or loaded
        }
        this.#reset();
        this.#item = marketHash;
        const load = this.#load = Symbol(marketHash);
        const isCurrent = () => this.#load === load;
        await (this.#loading = this.#loadFirst(marketHash, isCurrent));
    }

    async #loadFirst(marketHash: string, isCurrent: () => boolean): Promise<void> {
        try {
            // Don't send any requests if there's no place to show the result
            await dynamicNode({selector: () => this.#getBuyColumn(), timeout: 10000});
        } catch (e) {
            this.message("Buy column not found");
            return;
        }
        if (!isCurrent()) {
            return;
        }

        let props: Props|null = null;
        try {
            props = await this.load(decodeURIComponent(marketHash), isCurrent);
        } catch (e) {
            console.error(e);
        }
        if (!isCurrent()) {
            return;
        }
        if (!props) {
            this.message("Nothing to show");
            return;
        }
        this.#props = props;
        this.#mount();
    }

    /** Shows what changed since the line was loaded. Sends nothing, so a load() that does needs a reload() of its own. */
    protected refresh(): void {
        const load = this.#load;
        const {marketHash} = this.context;
        const isCurrent = () => load !== null && this.#load === load;
        this.#loading = this.#loading.then(async () => {
            if (!isCurrent() || this.#item !== marketHash) {
                return;
            }
            const props = await this.reload(decodeURIComponent(marketHash), this.#props, isCurrent);
            if (isCurrent() && props) {
                this.#props = props;
                this.#mounted?.update?.(props);
                this.#mount();
            }
        }).catch(e => console.error(e));
    }

    /** The item is known before its description, which onPageNav waits for. React can also replace the column later. */
    #onPageUpdate(): void {
        if (this.#item !== null && this.#item !== this.context.marketHash) {
            this.#reset();
        }
        this.#mount();
    }

    #mount(): void {
        const target = this.#getBuyColumn();
        if (!this.#props || !target || this.#mounted?.isConnected()) {
            return;
        }
        if (this.#mounted) {
            unmount(this.#mounted);
        }
        this.#mounted = this.mountLine(target, this.#props);
        this.message("Mounted");
    }
}
