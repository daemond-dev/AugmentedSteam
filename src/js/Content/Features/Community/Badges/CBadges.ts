import HTML from "@Core/Html/Html";
import CommunityUtils from "@Content/Modules/Community/CommunityUtils";
import DOMHelper from "@Content/Modules/DOM/DOMHelper";
import RequestData from "@Content/Modules/Data/RequestData";
import Context, {type ContextParams} from "@Content/Modules/Context/Context";
import {bootstrapLegacy, features} from "@Content/bootstrap";
import commonFeatures from "@Content/Features/Common/_commonFeatures";
import ASEventHandler from "@Content/Modules/Events/ASEventHandler";
import FCardExchangeLinks from "@Content/Features/Community/Badges/FCardExchangeLinks";
import FBadgeSortAndFilter from "@Content/Features/Community/Badges/FBadgeSortAndFilter";
import BlockingWaitDialog from "@Core/Modals/BlockingWaitDialog";
import {L} from "@Core/Localization/Localization";
import {__loading} from "@Strings/_strings";
import BadgeLevels from "@Content/Modules/Community/BadgeLevels";
import {getLoadError} from "@Content/Modules/Market/loadError";
import SteamQueue, {BulkDelay} from "@Content/Modules/Market/SteamQueue";
import FMarketStatus from "@Content/Features/Community/Badges/FMarketStatus";
import FBadgeBids from "@Content/Features/Community/Badges/FBadgeBids";
import FBadgeCalculations from "@Content/Features/Community/Badges/FBadgeCalculations";

export default class CBadges extends Context {

    readonly myProfile: boolean;

    hasUnloadedPages: boolean;
    readonly pageUpdateEvent: ASEventHandler<void>
    readonly marketsUpdateEvent: ASEventHandler<void>; // when other badges are marked as closed than before
    readonly bidsUpdateEvent: ASEventHandler<void>; // after the user loaded something about the bids, or more badges
    readonly #pages: Map<number, {text: string, loadedAt: number}> = new Map(); // for as long as this page is open
    readonly #rowTimes: WeakMap<Element, number> = new WeakMap();

    constructor(params: ContextParams) {
        super(params);

        this.myProfile = CommunityUtils.userIsOwner(this.user);
        this.hasUnloadedPages = document.querySelector(".profile_paging") !== null;

        this.pageUpdateEvent = new ASEventHandler();
        this.marketsUpdateEvent = new ASEventHandler();
        this.bidsUpdateEvent = new ASEventHandler();
    }

    /** The inventory page needs them, and every page shown is a request it doesn't have to make */
    saveLevels(dom: ParentNode): void {
        if (this.myProfile) {
            BadgeLevels.saveFromBadgesPage(dom, this.user.steamId)
                .catch(e => console.error(e));
        }
    }

    triggerPageUpdatedEvent(): void {
        this.pageUpdateEvent.dispatch();
    }

    /** When the page this badge came with was loaded. Null for the badges that were on this page from the start. */
    getRowTime(row: Element): number|null {
        return this.#rowTimes.get(row) ?? null;
    }

    async #loadPage(p: number, url: URL): Promise<{text: string, loadedAt: number}> {
        let page = this.#pages.get(p);
        if (!page) {
            page = await SteamQueue.run(async () => {
                const loadedAt = Date.now();
                return {text: await RequestData.getText(url), loadedAt};
            }, {delay: BulkDelay});
            this.#pages.set(p, page);
            this.saveLevels(HTML.toDom(page.text));
        }
        return page;
    }

    /**
     * Each page is only asked for once, also when the one after it failed
     * @throws when a page can't load, with a message for the user
     */
    async *eachBadgePage(): AsyncGenerator<DocumentFragment> {

        let loaded: number = 1;
        let pages: number = 0;

        const url = new URL(window.location.origin + window.location.pathname);
        const params = new URLSearchParams(window.location.search);
        const sort = params.get("sort");
        if (sort) {
            url.searchParams.set("sort", sort);
        }

        const skip = Number(params.get("p") ?? 1);
        const lastPageNode = DOMHelper.selectLastNode(document, ".pagelink");
        if (!lastPageNode) {
            console.error("Couldn't find .pagelink");
            return;
        }
        pages = Number(lastPageNode.textContent);

        const dialog = new BlockingWaitDialog(
            L(__loading),
            () => `${loaded}/${pages}`
        );
        dialog.update();

        try {
            for (let p = 1; p <= pages; p++) {
                if (p === skip) { continue; }

                url.searchParams.set("p", String(p));

                try {
                    const {text, loadedAt} = await this.#loadPage(p, new URL(url));
                    const dom = HTML.toDom(text);
                    for (const row of dom.querySelectorAll(".badge_row")) {
                        this.#rowTimes.set(row, loadedAt);
                    }
                    yield dom;
                } catch (err) {
                    // Without this page, the list and the totals would only look complete
                    console.error(`Failed to request ${url.toString()}: ${err}`);
                    throw new Error(getLoadError(err, "A page of badges didn't load. Check your connection, then try again."));
                }
                loaded++;
                dialog.update();
            }
        } finally {
            dialog.dismiss();
        }
    }
}


/**
 * @contentScript
 * @match *://steamcommunity.com/(id|profiles)/*\/badges
 */
export async function run(): Promise<void> {
    const params = await bootstrapLegacy();
    const context = new CBadges(params);
    context.saveLevels(document);

    await features(context, [
        ...commonFeatures(),
        FCardExchangeLinks,
        FBadgeSortAndFilter,
        FBadgeCalculations,
        FMarketStatus,
        FBadgeBids,
    ]);
}