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
import {isOld, ListAge} from "@Content/Modules/Market/age";
import {getLoadError} from "@Content/Modules/Market/loadError";
import SteamQueue, {BulkDelay} from "@Content/Modules/Market/SteamQueue";
import {BadgeLoads} from "@Content/Features/Community/Badges/badgeLoads.svelte";
import FMarketStatus from "@Content/Features/Community/Badges/FMarketStatus";
import FBadgeBids from "@Content/Features/Community/Badges/FBadgeBids";
import {type BadgeCostsLoad, type BadgeListState, getBadgeKey, type LoadedPage, SavedPages} from "@Content/Features/Community/Badges/badgeListState";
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
    readonly outlinesUpdateEvent: ASEventHandler<void>; // when the bids on some badges have another state than before
    levelsSaved: Promise<unknown> = Promise.resolve(); // once the levels on every page that's shown are
    readonly loads: BadgeLoads = new BadgeLoads();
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
        this.outlinesUpdateEvent = new ASEventHandler();
    }

    /** The inventory page needs them, and every page shown is a request it doesn't have to make */
    saveLevels(dom: ParentNode): void {
        if (this.myProfile) {
            const saving = BadgeLevels.saveFromBadgesPage(dom, this.user.steamId).catch(e => console.error(e));
            this.levelsSaved = Promise.all([this.levelsSaved, saving]);
        }
    }

    triggerPageUpdatedEvent(): void {
        this.pageUpdateEvent.dispatch();
    }

    /** When the page this badge came with was loaded. Null for the badges that were on this page from the start. */
    getRowTime(row: Element): number|null {
        return this.#rowTimes.get(row) ?? null;
    }

    async #loadPage(p: number, url: URL, useSaved: boolean): Promise<LoadedPage> {
        let page = this.#pages.get(p) ?? (useSaved ? await this.#getSavedPage(url) : null);
        if (page) {
            this.#pages.set(p, page);
        } else {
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

    /** From the last hours, unless the user made one of its badges since */
    async #getSavedPage(url: URL): Promise<LoadedPage|null> {
        try {
            const page = await SavedPages.get(url.href);
            return page && !isOld(page.loadedAt, Date.now(), ListAge) && !await this.#isOutdated([this.#parse(page)], []) ? page : null;
        } catch (e) {
            console.error(e);
            return null;
        }
    }

    /** What to save when the costs of every unfinished badge are known. Null while there are pages that can have more of them. */
    get listPages(): Pick<BadgeCostsLoad, "sort"|"page"|"pages">|null {
        return this.hasUnloadedUnfinished || this.#addedPages.size === 0
            ? null
            : {sort: this.#sort, page: this.#currentPage, pages: this.addedPages};
    }

    /** Whether the list of that load can be shown without asking Steam for a page */
    async canShowSaved({sort, page, pages}: BadgeCostsLoad): Promise<boolean> {
        return sort === this.#sort && page === this.#currentPage && SavedPages.areFresh(pages.map(p => this.#getPageUrl(p).href));
    }

    /** Steam's default order has the unfinished badges first */
    get #isUnfinishedFirst(): boolean {
        const link = document.querySelector<HTMLAnchorElement>(".profile_badges_sortoptions a.active");
        return link !== null && new URL(link.href).searchParams.get("sort") === "p";
    }

    get #sort(): string|null {
        return new URLSearchParams(window.location.search).get("sort");
    }

    get #currentPage(): number {
        return Number(new URLSearchParams(window.location.search).get("p") ?? 1);
    }

    /**
     * Adds the badges of the other pages to the list
     * @param onlyUnfinished Stops at the first page that only has finished badges, when the order allows it
     * @param useSaved Doesn't ask Steam for the ones that were loaded in the last hours
     * @throws when a page can't load, with a message for the user. Nothing is added then, and the page links stay.
     */
    async addPages(onlyUnfinished: boolean, useSaved: boolean = false): Promise<void> {
        const sheet = document.querySelector(".badges_sheet");
        if (!sheet || !(onlyUnfinished ? this.hasUnloadedUnfinished : this.hasUnloadedPages)) {
            return;
        }
        const canStop = onlyUnfinished && this.#isUnfinishedFirst;
        const added: Array<[number, DocumentFragment]> = [];
        let isComplete = true;
        for await (const [p, dom] of this.#eachPage(useSaved)) {
            added.push([p, dom]);
            if (canStop && !Array.from(dom.querySelectorAll<HTMLElement>(".badge_row")).some(isUnfinished)) {
                isComplete = false;
                break;
            }
        }
        this.#append(sheet, added, isComplete);
    }

    /** How many requests addPages() would send, at most. Null when there is nothing to add. */
    async countRequests(onlyUnfinished: boolean, useSaved: boolean): Promise<number|null> {
        if (!(onlyUnfinished ? this.hasUnloadedUnfinished : this.hasUnloadedPages)) {
            return null;
        }
        const canStop = onlyUnfinished && this.#isUnfinishedFirst;
        let count = 0;
        for (let p = 1; p <= this.#pageCount; p++) {
            if (p === this.#currentPage || this.#addedPages.has(p)) {
                continue;
            }
            const page = this.#pages.get(p) ?? (useSaved ? await this.#getSavedPage(this.#getPageUrl(p)) : null);
            if (!page) {
                count++;
            } else if (canStop && !Array.from(this.#parse(page).querySelectorAll<HTMLElement>(".badge_row")).some(isUnfinished)) {
                break; // the load ends here too
            }
        }
        return count;
    }

    get #pageCount(): number {
        return Number(DOMHelper.selectLastNode(document, ".pagelink")?.textContent ?? 0);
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
            await this.addPages(!isComplete, added.length < pages.length); // only asks Steam for the missing ones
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
        if (this.#sort) {
            url.searchParams.set("sort", this.#sort);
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
    async *#eachPage(useSaved: boolean = false): AsyncGenerator<[number, DocumentFragment]> {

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
                    yield [p, this.#parse(await this.#loadPage(p, url, useSaved))];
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