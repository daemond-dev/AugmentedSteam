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
import {type BadgeListState, getBadgeKey, type LoadedPage, SavedPages} from "@Content/Features/Community/Badges/badgeListState";
import BadgeVisits from "@Content/Modules/Community/BadgeVisits";
import AppId from "@Content/Modules/GameId/AppId";
import {getCollected, isUnfinished} from "@Content/Features/Community/Badges/badgeRows";
import FBadgeCalculations from "@Content/Features/Community/Badges/FBadgeCalculations";

export default class CBadges extends Context {

    readonly myProfile: boolean;

    hasUnloadedPages: boolean;
    hasUnloadedUnfinished: boolean; // false as well when only pages with finished badges are left
    readonly pageUpdateEvent: ASEventHandler<void>
    readonly marketsUpdateEvent: ASEventHandler<void>; // when other badges are marked as closed than before
    readonly bidsUpdateEvent: ASEventHandler<void>; // after the user loaded something about the bids, or more badges
    readonly #pages: Map<number, LoadedPage> = new Map(); // for as long as this page is open
    readonly #addedPages: Set<number> = new Set(); // their badges are in the list already
    readonly #rowTimes: WeakMap<Element, number> = new WeakMap();

    constructor(params: ContextParams) {
        super(params);

        this.myProfile = CommunityUtils.userIsOwner(this.user);
        this.hasUnloadedPages = document.querySelector(".profile_paging") !== null;

        this.hasUnloadedUnfinished = this.hasUnloadedPages;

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

    async #loadPage(p: number, url: URL): Promise<LoadedPage> {
        let page = this.#pages.get(p);
        if (!page) {
            page = await SteamQueue.run(async () => {
                const loadedAt = Date.now();
                return {text: await RequestData.getText(url), loadedAt};
            }, {delay: BulkDelay});
            this.#pages.set(p, page);
            SavedPages.add(url.href, page).catch(e => console.error(e));
            this.saveLevels(HTML.toDom(page.text));
        }
        return page;
    }

    /** Steam's default order has the unfinished badges first */
    get #isUnfinishedFirst(): boolean {
        const link = document.querySelector<HTMLAnchorElement>(".profile_badges_sortoptions a.active");
        return link !== null && new URL(link.href).searchParams.get("sort") === "p";
    }

    get #currentPage(): number {
        return Number(new URLSearchParams(window.location.search).get("p") ?? 1);
    }

    /**
     * Adds the badges of the other pages to the list
     * @param onlyUnfinished Stops at the first page that only has finished badges, when the order allows it
     * @throws when a page can't load, with a message for the user. Nothing is added then, and the page links stay.
     */
    async addPages(onlyUnfinished: boolean): Promise<void> {
        const sheet = document.querySelector(".badges_sheet");
        if (!sheet || !(onlyUnfinished ? this.hasUnloadedUnfinished : this.hasUnloadedPages)) {
            return;
        }
        const canStop = onlyUnfinished && this.#isUnfinishedFirst;
        const added: Array<[number, DocumentFragment]> = [];
        let isComplete = true;
        for await (const [p, dom] of this.#eachPage()) {
            added.push([p, dom]);
            if (canStop && !Array.from(dom.querySelectorAll<HTMLElement>(".badge_row")).some(isUnfinished)) {
                isComplete = false;
                break;
            }
        }
        this.#append(sheet, added, isComplete);
    }

    get addedPages(): number[] {
        return Array.from(this.#addedPages);
    }

    /**
     * The list as the user left it. Sends nothing, unless a badge was made or moved to another page since.
     * @throws when a page can't load, with a message for the user
     */
    async restorePages({pages, isComplete, badges}: BadgeListState): Promise<void> {
        const sheet = document.querySelector(".badges_sheet");
        if (!sheet || !this.hasUnloadedPages || pages.length === 0) {
            return;
        }
        const saved = await Promise.all(pages.map(async p => [p, await SavedPages.get(this.#getPageUrl(p).href)] as const))
            .catch(e => {
                console.error(e);
                return [];
            });
        const added = saved.flatMap(([p, page]): Array<[number, DocumentFragment]> => page ? [[p, this.#parse(page)]] : []);
        if (added.length < pages.length || await this.#isOutdated(added.map(([, dom]) => dom), badges)) {
            await this.addPages(!isComplete);
            return;
        }
        for (const [p, page] of saved) {
            this.#pages.set(p, page!);
        }
        this.#append(sheet, added, isComplete);
    }

    async #isOutdated(doms: DocumentFragment[], badges: string[]): Promise<boolean> {
        const visits = await BadgeVisits.getAll(this.user.steamId);
        const found = new Set(Array.from(document.querySelectorAll<HTMLElement>(".badge_row"), getBadgeKey));
        for (const row of doms.flatMap(dom => Array.from(dom.querySelectorAll<HTMLElement>(".badge_row")))) {
            const key = getBadgeKey(row);
            const cards = getCollected(row);
            const visit = key.includes("border=1") ? null : visits.get(AppId.fromGameCardUrl(key) ?? 0);
            // More cards are missing than before, so the user made the badge or gave cards away
            if (visit && cards && visit.at > this.#rowTimes.get(row)! && visit.missing.length > cards.size - cards.collected) {
                return true;
            }
            found.add(key);
        }
        return badges.some(badge => !found.has(badge));
    }

    #parse({text, loadedAt}: LoadedPage): DocumentFragment {
        const dom = HTML.toDom(text);
        for (const row of dom.querySelectorAll(".badge_row")) {
            this.#rowTimes.set(row, loadedAt);
        }
        return dom;
    }

    #getPageUrl(p: number): URL {
        const url = new URL(window.location.origin + window.location.pathname);
        const sort = new URLSearchParams(window.location.search).get("sort");
        if (sort) {
            url.searchParams.set("sort", sort);
        }
        url.searchParams.set("p", String(p));
        return url;
    }

    #append(sheet: Element, pages: Array<[number, DocumentFragment]>, isComplete: boolean): void {
        // A badge can move to the next page between two loads
        const found = new Set(Array.from(sheet.querySelectorAll<HTMLElement>(".badge_row"), getBadgeKey));
        for (const [p, dom] of pages) {
            this.#addedPages.add(p);
            for (const row of dom.querySelectorAll<HTMLElement>(".badges_sheet .badge_row")) {
                const key = getBadgeKey(row);
                if (key && found.has(key)) {
                    row.remove();
                }
                found.add(key);
            }
            sheet.append(...(dom.querySelector(".badges_sheet")?.children ?? []));
        }
        this.hasUnloadedPages = !isComplete;
        this.hasUnloadedUnfinished = false;
        for (const node of document.querySelectorAll<HTMLElement>(".profile_paging")) {
            node.style.display = "none";
        }
        this.triggerPageUpdatedEvent(); // once, everything reads the whole list again

        for (const img of sheet.querySelectorAll<HTMLImageElement>("[data-delayed-image]")) {
            img.loading = "lazy";
            img.src = img.dataset.delayedImage!;
        }
    }

    /** The pages whose badges aren't in the list */
    async *eachBadgePage(): AsyncGenerator<DocumentFragment> {
        for await (const [, dom] of this.#eachPage()) {
            yield dom;
        }
    }

    /**
     * Each page is only asked for once, also when the one after it failed
     * @throws when a page can't load, with a message for the user
     */
    async *#eachPage(): AsyncGenerator<[number, DocumentFragment]> {

        let loaded: number = 1 + this.#addedPages.size;
        let pages: number = 0;

        const skip = this.#currentPage;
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
                if (p === skip || this.#addedPages.has(p)) { continue; }

                const url = this.#getPageUrl(p);
                try {
                    yield [p, this.#parse(await this.#loadPage(p, url))];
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