import HTML from "@Core/Html/Html";
import CommunityUtils from "@Content/Modules/Community/CommunityUtils";
import DOMHelper from "@Content/Modules/DOM/DOMHelper";
import Step from "@Content/Modules/Context/Step";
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
import BadgeLevels, {getBadgeKey as getLevelKey} from "@Content/Modules/Community/BadgeLevels";
import {getLoadError} from "@Content/Modules/Market/loadError";
import SteamQueue, {BulkDelay} from "@Content/Modules/Market/SteamQueue";
import {BadgeLoads} from "@Content/Features/Community/Badges/badgeLoads.svelte";
import FMarketStatus from "@Content/Features/Community/Badges/FMarketStatus";
import FBadgeBids from "@Content/Features/Community/Badges/FBadgeBids";
import {type BadgeCostsLoad, type BadgeListState, getBadgeKey, type LoadedPage, SavedPages} from "@Content/Features/Community/Badges/badgeListState";
import BadgeVisits, {type BadgeVisit} from "@Content/Modules/Community/BadgeVisits";
import {getPageTimes} from "@Content/Modules/Community/pageTime";
import AppId from "@Content/Modules/GameId/AppId";
import {getCardIcon, getCollected, isReady, isUnfinished} from "@Content/Features/Community/Badges/badgeRows";
import FBadgeCalculations from "@Content/Features/Community/Badges/FBadgeCalculations";

export default class CBadges extends Context {

    readonly myProfile: boolean;

    hasUnloadedPages: boolean;
    hasUnloadedUnfinished: boolean; // false as well when only pages with finished badges are left
    readonly pageUpdateEvent: ASEventHandler<void>
    readonly marketsUpdateEvent: ASEventHandler<void>; // when other badges are marked as closed than before
    readonly bidsUpdateEvent: ASEventHandler<void>; // after the user loaded something about the bids, or more badges
    readonly outlinesUpdateEvent: ASEventHandler<void>; // when the bids or duplicates of some badges are other ones than before
    areItemsKnown: boolean = false; // without them, no badge says how many duplicates there are
    levelsSaved: Promise<unknown> = Promise.resolve(); // once the levels on every page that's shown are
    readonly restored: Step = new Step(); // the saved pages are in the list, if it gets any
    readonly marked: Step = new Step(); // the badges with a closed market are
    readonly loads: BadgeLoads = new BadgeLoads();
    readonly #pages: Map<number, LoadedPage> = new Map(); // for as long as this page is open
    readonly #addedPages: Set<number> = new Set(); // their badges are in the list already
    readonly #rowTimes: WeakMap<Element, number> = new WeakMap();
    #addedNodes: Element[] = [];
    readonly #ownPage: LoadedPage|null; // the badges this page came with, as Steam sent them
    #before: {page: LoadedPage, badges: Set<string>}|null = null; // the same from before the user went back, and everything that was in the list

    constructor(params: ContextParams) {
        super(params);

        this.myProfile = CommunityUtils.userIsOwner(this.user);
        this.hasUnloadedPages = document.querySelector(".profile_paging") !== null;

        this.hasUnloadedUnfinished = this.hasUnloadedPages;

        const sheet = this.myProfile && this.hasUnloadedPages ? document.querySelector(".badges_sheet") : null;
        this.#ownPage = sheet && {text: sheet.outerHTML, loadedAt: getPageTimes()[0]!};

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

    async #loadPage(url: URL): Promise<LoadedPage> {
        const loaded = await SteamQueue.run(async () => {
            const loadedAt = Date.now();
            return {text: await RequestData.getText(url), loadedAt};
        }, {delay: BulkDelay});
        const dom = HTML.toDom(loaded.text);
        this.saveLevels(dom);
        const page = this.#clean(loaded, dom);
        SavedPages.add(url.href, page).catch(e => console.error(e));
        return page;
    }

    #clean(page: LoadedPage, dom: DocumentFragment): LoadedPage {
        const sheet = dom.querySelector(".badges_sheet");
        return sheet ? {text: sheet.outerHTML, loadedAt: page.loadedAt, isClean: true} : page;
    }

    async #getSavedPage(url: URL): Promise<LoadedPage|null> {
        try {
            const saved = await SavedPages.get(url.href);
            if (!saved || saved.isClean) {
                return saved;
            }
            const page = this.#clean(saved, HTML.toDom(saved.text));
            SavedPages.add(url.href, page).catch(e => console.error(e));
            return page;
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
        this.#saveOwnPage();
        await this.#append(sheet, added, isComplete);
    }

    #saveOwnPage(): void {
        if (this.#ownPage && !this.#before) {
            SavedPages.add(this.#getPageUrl(this.#currentPage).href, this.#ownPage).catch(e => console.error(e));
        }
    }

    /** Adds the pages with unfinished badges, only when that sends nothing */
    async addSavedPages(): Promise<void> {
        const sheet = document.querySelector(".badges_sheet");
        if (!sheet || !this.hasUnloadedUnfinished) {
            return;
        }
        const {found, missing, isComplete} = await this.#findPages(true, true);
        if (missing > 0 || !this.hasUnloadedUnfinished) {
            return;
        }
        const added: Array<[number, DocumentFragment]> = [];
        const known = this.#getKnown();
        for (const [p, {page, dom}] of found) {
            this.#pages.set(p, page);
            added.push([p, dom ?? await this.#parse(page, known)]);
        }
        this.#saveOwnPage();
        await this.#append(sheet, added, isComplete);
    }

    /** Back to the badges this page came with. The others stay in memory, so adding them again sends nothing. */
    removePages(): void {
        for (const node of this.#addedNodes) {
            node.remove();
        }
        this.#addedNodes = [];
        this.#addedPages.clear();
        this.hasUnloadedPages = true;
        this.hasUnloadedUnfinished = true;
        for (const node of document.querySelectorAll<HTMLElement>(".profile_paging")) {
            node.style.display = "";
        }
        this.triggerPageUpdatedEvent();
    }

    /** How many requests addPages() would send, at most. Null when there is nothing to add. */
    async countRequests(onlyUnfinished: boolean, useSaved: boolean): Promise<number|null> {
        if (!(onlyUnfinished ? this.hasUnloadedUnfinished : this.hasUnloadedPages)) {
            return null;
        }
        return (await this.#findPages(onlyUnfinished, useSaved)).missing;
    }

    /** What addPages() would add, as far as it's here, and how many pages it would ask Steam for, at most */
    async #findPages(onlyUnfinished: boolean, useSaved: boolean): Promise<{
        found: Map<number, {page: LoadedPage, dom: DocumentFragment|null}>, // null when nothing had to look inside
        missing: number,
        isComplete: boolean // false when it stopped at a page with only finished badges
    }> {
        const canStop = onlyUnfinished && this.#isUnfinishedFirst;
        const found: Map<number, {page: LoadedPage, dom: DocumentFragment|null}> = new Map();
        const known = canStop ? this.#getKnown() : undefined;
        let missing = 0;
        for (let p = 1; p <= this.#pageCount; p++) {
            if (p === this.#currentPage || this.#addedPages.has(p)) {
                continue;
            }
            const page = this.#pages.get(p) ?? (useSaved ? await this.#getSavedPage(this.#getPageUrl(p)) : null);
            if (!page) {
                missing++;
                continue;
            }
            const dom = canStop ? await this.#parse(page, known) : null;
            found.set(p, {page, dom});
            if (dom && !Array.from(dom.querySelectorAll<HTMLElement>(".badge_row")).some(isUnfinished)) {
                return {found, missing, isComplete: false}; // the load ends here too
            }
        }
        return {found, missing, isComplete: true};
    }

    get #pageCount(): number {
        return Number(DOMHelper.selectLastNode(document, ".pagelink")?.textContent ?? 0);
    }

    get addedPages(): number[] {
        return Array.from(this.#addedPages);
    }

    /**
     * The list as the user left it. Only asks Steam for pages that aren't saved anymore.
     * @throws when a page can't load, with a message for the user
     */
    async restorePages({pages, isComplete, badges}: BadgeListState): Promise<void> {
        const sheet = document.querySelector(".badges_sheet");
        if (!sheet || !this.hasUnloadedPages || pages.length === 0) {
            return;
        }
        const own = await this.#getSavedPage(this.#getPageUrl(this.#currentPage));
        this.#before = own && {page: own, badges: new Set(badges)};
        const added: Array<[number, DocumentFragment]> = [];
        const known = this.#getKnown();
        for (const p of pages) {
            const page = await this.#getSavedPage(this.#getPageUrl(p));
            if (page) {
                this.#pages.set(p, page);
                added.push([p, await this.#parse(page, known)]);
            }
        }
        if (added.length < pages.length) {
            await this.addPages(!isComplete, true);
            return;
        }
        await this.#append(sheet, added, isComplete);
    }

    #getKnown() {
        return Promise.all([BadgeVisits.getAll(this.user.steamId), BadgeLevels.getSaved(this.user.steamId)]);
    }

    /**
     * With what the badge pages said since this one was loaded
     * @param known For more than one page, so that it's read once
     */
    async #parse({text, loadedAt, isClean}: LoadedPage, known = this.#getKnown()): Promise<DocumentFragment> {
        const [visits, levels] = await known;
        const dom = isClean ? HTML.fromClean(text) : HTML.toDom(text);
        for (const row of dom.querySelectorAll<HTMLElement>(".badge_row")) {
            this.#rowTimes.set(row, loadedAt);
            const key = getBadgeKey(row);
            const appid = key.includes("border=1") ? null : AppId.fromGameCardUrl(key);
            const visit = appid ? visits.get(appid) : null;
            if (appid && visit && visit.at > loadedAt) {
                this.#correct(row, visit, (levels[getLevelKey(appid, false)]?.level ?? 0) > 0);
            }
        }
        return dom;
    }

    /** More cards are missing than before when the user made the badge or gave cards away */
    #correct(row: HTMLElement, {size, missing}: BadgeVisit, isMade: boolean): void {
        const info = row.querySelector(".badge_progress_info");
        if (info && missing.length > 0 && isReady(row)) {
            row.querySelector(".badge_craft_button")!.remove();
            info.textContent = `${size} of ${size} cards collected`;
        }
        const cards = getCollected(row);
        if (!cards || !info || size !== cards.size || missing.length <= size - cards.collected) {
            return;
        }
        const collected = size - missing.length;
        const text = info.textContent ?? "";
        const place = Number(text.match(/\d+/)![0]) > cards.collected ? 1 : 0; // the total comes first in some languages
        let i = 0;
        info.textContent = text.replace(/\d+/g, number => i++ === place ? String(collected) : number);

        const icons = new Set(missing.map(({icon}) => icon));
        for (const card of row.querySelectorAll(".badge_progress_card.owned")) {
            const img = card.querySelector("img");
            if (collected === 0 || (img && icons.has(getCardIcon(img)))) {
                card.classList.replace("owned", "unowned");
            }
        }
        if (isMade) {
            row.dataset.asMade = ""; // it can still have the picture of a badge that was never made
        }
    }

    #getPageUrl(p: number): URL {
        const url = new URL(window.location.origin + window.location.pathname);
        if (this.#sort) {
            url.searchParams.set("sort", this.#sort);
        }
        url.searchParams.set("p", String(p));
        return url;
    }

    async #append(sheet: Element, pages: Array<[number, DocumentFragment]>, isComplete: boolean): Promise<void> {
        const before = this.#before && await this.#parse(this.#before.page);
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
            this.#addedNodes.push(...(dom.querySelector(".badges_sheet")?.children ?? []));
        }
        // The saved pages don't have one that was on this page before and moved to another
        for (const row of before?.querySelectorAll<HTMLElement>(".badge_row") ?? []) {
            const key = getBadgeKey(row);
            if (this.#before!.badges.has(key) && !found.has(key)) {
                this.#addedNodes.push(row);
            }
        }
        sheet.append(...this.#addedNodes.filter(node => !node.isConnected));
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

        let dialog: BlockingWaitDialog|null = null; // only for a page that isn't here yet

        try {
            for (let p = 1; p <= pages; p++) {
                if (p === skip || this.#addedPages.has(p)) { continue; }

                const url = this.#getPageUrl(p);
                try {
                    let page = this.#pages.get(p) ?? (useSaved ? await this.#getSavedPage(url) : null);
                    if (!page) {
                        dialog ??= new BlockingWaitDialog(L(__loading), () => `${loaded}/${pages}`);
                        dialog.update();
                        page = await this.#loadPage(url);
                    }
                    this.#pages.set(p, page);
                    yield [p, await this.#parse(page)];
                } catch (err) {
                    // Without this page, the list and the totals would only look complete
                    console.error(`Failed to request ${url.toString()}: ${err}`);
                    throw new Error(getLoadError(err, "A page of badges didn't load. Check your connection, then try again."));
                }
                loaded++;
                dialog?.update();
            }
        } finally {
            dialog?.dismiss();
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