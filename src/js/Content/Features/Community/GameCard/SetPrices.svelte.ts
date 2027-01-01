import type {GameMarketStatus, LoadedPrices, PackListing} from "@Content/Features/Community/GameCard/FCardMarketLinks";
import {getLoadError} from "@Content/Modules/Market/loadError";
import type {TMarketSearchAsset} from "@Content/Modules/Market/MarketSearch";

/** What the page shows from one list of prices */
export interface SetView {
    assets: Promise<TMarketSearchAsset[]|null>,
    status: Promise<GameMarketStatus>,
    isClosed: Promise<boolean>,
    pack: Promise<PackListing|null>
}

/** The prices of the game's cards. Loading them again replaces the view, so what's on the page follows. */
export default class SetPrices {

    view: SetView = $state.raw()!;
    loadedAt: number|null = $state(null); // null when there are none
    isLoading: boolean = $state(false);
    wasRenewed: boolean = $state(false);
    error: string|null = $state(null);

    readonly #getView: (prices: Promise<LoadedPrices|null>) => SetView;
    readonly #load: () => Promise<LoadedPrices>;

    /** @param load Sends the request, and updates what doesn't read the view */
    constructor(
        prices: Promise<LoadedPrices|null>,
        getView: (prices: Promise<LoadedPrices|null>) => SetView,
        load: () => Promise<LoadedPrices>
    ) {
        this.#getView = getView;
        this.#load = load;
        this.view = getView(prices);
        prices.then(loaded => this.loadedAt = loaded?.loadedAt ?? null)
            .catch(e => console.error(e));
    }

    /** The old ones stay when it fails */
    async load(): Promise<void> {
        if (this.isLoading) {
            return;
        }
        this.isLoading = true;
        this.error = null;
        try {
            const loaded = await this.#load();
            this.view = this.#getView(Promise.resolve(loaded));
            this.loadedAt = loaded.loadedAt;
            this.wasRenewed = true;
        } catch (e) {
            console.error(e);
            this.error = getLoadError(e, "Couldn't load the prices. Wait a minute, then try again.");
        }
        this.isLoading = false;
    }
}
