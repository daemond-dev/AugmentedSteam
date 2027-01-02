import Feature from "@Content/Modules/Context/Feature";
import {holdPage} from "@Content/Modules/Context/pageHold";
import type CBadges from "@Content/Features/Community/Badges/CBadges";
import HTML from "@Core/Html/Html";
import {mount} from "svelte";
import BadgeSort from "@Content/Features/Community/Badges/Components/BadgeSort.svelte";
import BadgeFilter from "@Content/Features/Community/Badges/Components/BadgeFilter.svelte";
import "./FBadgeSortAndFilter.css";
import AlertDialog from "@Core/Modals/AlertDialog";
import LocalStorage from "@Core/Storage/LocalStorage";
import Settings from "@Core/Storage/Settings.svelte";
import {
    type BadgeListState, type BadgeOrder, getBadgeKey, getChoices, getListState, getShowOthers, keepInPlace, keepPlaceInMemory, saveChoices, SavedPages, saveListState,
    saveShowOthers
} from "@Content/Features/Community/Badges/badgeListState";
import {isFromHistory} from "@Content/Modules/Community/pageTime";
import {BadgeFilters} from "@Content/Features/Community/Badges/badgeFilters.svelte";
import {getCollected, isReady, isWanted} from "@Content/Features/Community/Badges/badgeRows";

/** Finished badges have nothing to buy, so the user doesn't want them in these orders. They can still tick them. */
function isForUnfinished(order: BadgeOrder|null): boolean {
    return order === "cost" || order === "remain";
}

export default class FBadgeSortAndFilter extends Feature<CBadges> {

    readonly #header: HTMLElement;
    #order: BadgeOrder|null = null;
    #native: string|null = null; // the one of Steam's orders the user chose
    readonly #filters: BadgeFilters = new BadgeFilters();
    readonly #controls: HTMLElement = document.createElement("div");
    readonly #places: WeakMap<HTMLElement, number> = new WeakMap(); // in the order Steam sent the badges
    #nextPlace: number = 0;
    #sortPage: (() => void)|null = null; // the last one chosen, when it changes with what's loaded

    constructor(context: CBadges) {
        super(context);
        this.#header = document.querySelector<HTMLElement>(".profile_badges_header")!;
        this.#controls.className = "as-badge-controls";
    }

    override async isEnabled(): Promise<boolean> {
        return Settings.misc_community;
    }

    override async apply(): Promise<void> {
        const state = this.context.myProfile ? getListState() : null;
        const choices = this.context.myProfile ? getChoices() : {};
        const chosen = state ?? choices;
        this.#order = chosen.order ?? null;
        this.#native = choices.native ?? null;
        if (this.#openNative()) {
            holdPage(this.context.restored.done);
            return;
        }
        this.#filters.onlyDrops = chosen.onlyDrops ?? false;
        this.#filters.onlyDuplicates = chosen.onlyDuplicates ?? false;
        this.#filters.onlyReady = chosen.onlyReady ?? false;
        this.#filters.showFinished = chosen.showFinished ?? !isForUnfinished(this.#order);
        if (choices.isBinder && !state && !window.location.hash) {
            history.replaceState(history.state, "", "#binderview");
        }
        this.#filters.hasOthers = this.context.hasUnloadedPages;
        this.#header.append(this.#controls);
        this.#addSort();
        await this.#addFilter();
        this.#addView();
        if (!this.context.myProfile) {
            this.context.restored.finish();
            return;
        }
        keepPlaceInMemory();
        let isRestoring = state !== null;
        window.addEventListener("pagehide", () => {
            if (!isRestoring) { // what was saved before still counts then
                saveListState({
                    order: this.#order,
                    onlyDrops: this.#filters.onlyDrops,
                    onlyDuplicates: this.#filters.onlyDuplicates,
                    onlyReady: this.#filters.onlyReady,
                    showFinished: this.#filters.showFinished,
                    pages: this.context.addedPages,
                    isComplete: !this.context.hasUnloadedPages
                });
            }
        });
        SavedPages.clearOld().catch(e => console.error(e));
        const restoring = state ? this.#restore(state) : this.#start();
        restoring.catch(e => console.error(e)).finally(() => {
            isRestoring = false;
            this.context.restored.finish();
        });
        holdPage(this.context.restored.done);
    }

    /** Only Steam can put all pages in one of its own orders. A link to the list says none. */
    #openNative(): boolean {
        const active = this.#header.querySelector<HTMLAnchorElement>(".profile_badges_sortoptions a.active");
        if (!this.#native || !active || window.location.search || isFromHistory() || new URL(active.href).searchParams.get("sort") === this.#native) {
            return false;
        }
        window.location.replace(`?sort=${encodeURIComponent(this.#native)}${window.location.hash}`);
        return true;
    }

    /** A new visit, with what the user chose on the last one. Sends nothing. */
    async #start(): Promise<void> {
        if (getShowOthers() || isForUnfinished(this.#order)) {
            await this.context.addSavedPages().catch(e => console.error(e));
        }
        if (this.#order) {
            this.#sort(this.#order);
        }
    }

    #saveChoices(): void {
        if (this.context.myProfile) {
            const {onlyDrops, onlyDuplicates, onlyReady, showFinished, isBinder} = this.#filters;
            saveChoices({order: this.#order, native: this.#native, onlyDrops, onlyDuplicates, onlyReady, showFinished, isBinder});
        }
    }

    /** Puts the list back in the order the user left it, at the same badge */
    async #restore(state: BadgeListState): Promise<void> {
        await this.#showErrors(() => this.context.restorePages(state));
        if (state.order) {
            // Costs and bids come in later, until then it's the order from before
            const places = new Map(state.badges.map((badge, i) => [badge, i]));
            this.#sortBadgeRows(1, node => places.get(getBadgeKey(node)) ?? Infinity);
            this.#sort(state.order);
        }
        if (state.top) {
            keepInPlace(state.top);
        }
    }

    #sort(order: BadgeOrder): void {
        this.#order = order;
        this.#sortPage = order === "outbid" ? () => this.#sortOutbid() : order === "cost" ? () => this.#sortCost() : null;
        if (this.#sortPage) {
            this.#sortPage();
        } else if (order === "drops") {
            this.#sortBadgeRows(-1, node => Number(node.querySelector(".progress_info_bold")?.textContent?.match(/\d+/)?.[0] ?? 0));
        } else {
            this.#sortBadgeRows(1, node => {
                const cards = getCollected(node);
                return cards ? cards.size - cards.collected : Infinity;
            });
        }
        this.#putFreeFirst();
    }

    /** With only the duplicates in the list, the badges with one to trade now come before those that are all locked */
    #putFreeFirst(): void {
        if (this.#filters.onlyDuplicates) {
            this.#sortBadgeRows(1, ({dataset}) => Number(!(Number(dataset.asFreeDuplicates) > 0)));
        }
    }

    /** The chosen order, without what #putFreeFirst changed */
    #sortAgain(): void {
        this.#sortBadgeRows(1, node => this.#places.get(node) ?? Infinity);
        if (this.#order) {
            this.#sort(this.#order);
        } else {
            this.#putFreeFirst();
        }
    }

    #choose(order: BadgeOrder): void {
        this.#native = null;
        if (isForUnfinished(order) !== isForUnfinished(this.#order)) {
            this.#filters.showFinished = !isForUnfinished(order);
        }
        this.#sort(order);
        this.#applyFilters();
        this.#saveChoices();
    }

    #addSort(): void {
        const isOwnProfile = this.context.myProfile;
        const sortOptions = this.#header.querySelector<HTMLElement>(".profile_badges_sortoptions");
        if (!sortOptions) {
            return;
        }
        sortOptions.style.display = "none";

        const native: Array<[string, string]> = [];
        for (const node of sortOptions.querySelectorAll("a")) {
            const sort = new URL(node.href).searchParams.get("sort");
            if (sort) {
                native.push([sort, node.textContent!.trim()]);
            }
        }

        const activeText = sortOptions.querySelector(".active")!.textContent!.trim();

        mount(BadgeSort, {
            target: this.#controls,
            props: {
                filters: this.#filters,
                isOwnProfile,
                native,
                activeText,
                order: this.#order,
                onnative: (sort: string) => {
                    this.#order = null;
                    this.#native = sort;
                    this.#saveChoices();
                },
                onoutbid: () => this.#choose("outbid"),
                oncost: () => this.#loadPages(true).then(() => this.#choose("cost")),
                ondrops: () => this.#loadPages().then(() => this.#choose("drops")),
                onremain: () => this.#loadPages(true).then(() => this.#choose("remain"))
            }
        });

        this.context.bidsUpdateEvent.subscribe(() => {
            this.#sortPage?.();
            this.#putFreeFirst();
        });
    }

    #sortCost(): void {
        this.#sortBadgeRows(1, node => {
            const cards = getCollected(node);
            return cards && cards.collected >= cards.size ? 0 : Number(node.dataset.asCost ?? Number.MAX_SAFE_INTEGER);
        });
    }

    /** Only the badges that are on the page now, the others aren't worth a request for each page */
    #sortOutbid(): void {
        this.#sortBadgeRows(-1, ({dataset}) => dataset.asBids === "outbid" ? 2 : Number(dataset.asBids === "maybe"));
    }

    #sortBadgeRows(direction: -1|1, nodeValue: (node: HTMLElement) => number): void {
        const sheetNode = document.querySelector<HTMLElement>(".badges_sheet");
        if (!sheetNode) {
            return;
        }

        // Remove script tags that'll get in the way of associating rows with their scroll elements
        for (const script of sheetNode.querySelectorAll(":scope > script")) {
            script.remove();
        }

        const badgeRows: [HTMLElement, number][] = [];
        for (const node of sheetNode.querySelectorAll<HTMLElement>(".badge_row")) {
            badgeRows.push([node, nodeValue(node)]);
        }

        badgeRows.sort(direction > 0
            ? (a, b) => a[1] - b[1]
            : (a, b) => b[1] - a[1]);

        // Nothing moves when they're in that order already
        const rows = sheetNode.querySelectorAll(".badge_row");
        if (badgeRows.some(([row], i) => row !== rows[i])) {
            sheetNode.append(...badgeRows.map(([row]) => row));
        }
    }

    async #addFilter(): Promise<void> {
        const filters = this.#filters;
        const [showClosed, hideCovered] = await Promise.all([LocalStorage.get("show_closed_badges"), LocalStorage.get("hide_covered_badges")]);
        filters.showClosed = showClosed ?? false;
        filters.showCovered = !hideCovered;
        this.#applyFilters();

        mount(BadgeFilter, {
            target: this.#controls,
            props: {
                filters,
                isOwnProfile: this.context.myProfile,
                onchange: () => this.#changeFilters().catch(e => console.error(e)),
                ononly: () => {
                    this.#saveChoices();
                    this.#applyFilters();
                    this.#sortAgain();
                },
                onview: (isBinder: boolean) => {
                    window.location.hash = isBinder ? "binderview" : "";
                    this.#filters.isBinder = isBinder;
                    this.#saveChoices();
                },
                ondrops: () => this.#changeDrops().catch(e => console.error(e)),
                onothers: () => this.#changeOthers().catch(e => console.error(e))
            }
        });

        this.context.pageUpdateEvent.subscribe(() => this.#updateOthers());
        for (const event of [this.context.pageUpdateEvent, this.context.marketsUpdateEvent, this.context.outlinesUpdateEvent]) {
            event.subscribe(() => {
                this.#applyFilters();
                this.#putFreeFirst();
            });
        }
        const count = () => this.#countRequests().catch(e => console.error(e));
        this.context.restored.done.then(() => { // the saved pages don't count then
            count();
            this.context.pageUpdateEvent.subscribe(count);
        });
    }

    async #changeFilters(): Promise<void> {
        const {showClosed, showCovered} = this.#filters;
        this.#saveChoices();
        this.#applyFilters();
        await LocalStorage.set("show_closed_badges", showClosed);
        await LocalStorage.set("hide_covered_badges", !showCovered);
    }

    async #changeDrops(): Promise<void> {
        this.#saveChoices();
        this.#applyFilters();
        if (this.#filters.onlyDrops) {
            await this.#loadPages(); // does nothing when they're all in the list
        }
    }

    async #changeOthers(): Promise<void> {
        if (this.#filters.showOthers) {
            await this.#loadPages(true);
            if (this.#order) {
                this.#sort(this.#order);
            }
        } else {
            this.context.removePages();
        }
        this.#updateOthers(); // also when a page didn't load
        saveShowOthers(this.#filters.showOthers);
    }

    /** Some orders bring in the other pages as well */
    #updateOthers(): void {
        this.#filters.showOthers = this.context.addedPages.length > 0;
    }

    async #countRequests(): Promise<void> {
        this.#filters.allPages = await this.context.countRequests(false, false);
        this.#filters.unfinishedPages = await this.context.countRequests(true, true);
    }

    #applyFilters(): void {
        const filters = this.#filters;
        const isFiltered = filters.onlyDrops || filters.onlyDuplicates || filters.onlyReady;
        let closed = 0, covered = 0, finished = 0, duplicates = 0, ready = 0, total = 0, shown = 0;
        for (const row of document.querySelectorAll<HTMLElement>(".badge_row")) {
            if (!this.#places.has(row)) {
                this.#places.set(row, this.#nextPlace++);
            }
            const isClosed = row.classList.contains("as-closed-badge");
            const isCovered = row.classList.contains("as-bids-highest");
            const isFinished = !isWanted(row);
            const canCraft = isReady(row);
            const hasDuplicates = row.dataset.asFreeDuplicates !== undefined;
            const isOpen = !isClosed || filters.showClosed;

            // A finished badge can have duplicates to trade, and crafting needs no market
            const isShown = isFiltered
                ? (filters.onlyReady && canCraft) || (isOpen && ((filters.onlyDuplicates && hasDuplicates) || (filters.onlyDrops && this.#hasDrops(row))))
                : isOpen && (!isCovered || filters.showCovered) && (!isFinished || filters.showFinished);
            row.classList.toggle("as-hidden-badge", !isShown);

            total++;
            shown += Number(isShown);
            finished += Number(isFinished);
            closed += Number(isClosed);
            covered += Number(isCovered);
            ready += Number(canCraft);
            duplicates += Number(hasDuplicates && isOpen);
        }
        Object.assign(filters, {closed, covered, finished, ready, total, shown, duplicates: this.context.areItemsKnown ? duplicates : null});
    }

    #hasDrops(row: HTMLElement): boolean {
        const isMade = row.querySelector(".badge_info_unlocked") && !row.querySelector(".badge_current");
        return !isMade && /\d+/.test(row.querySelector(".progress_info_bold")?.textContent ?? "");
    }

    #addView(): void {
        this.context.pageUpdateEvent.subscribe(() => {
            if (this.#isBinderView) {
                this.#addBinderLines();
            }
        });
        window.addEventListener("hashchange", () => { this.#toggleBinderView(); });
        this.#toggleBinderView();
    }

    #loadPages(onlyUnfinished: boolean = false): Promise<void> {
        return this.#showErrors(() => this.context.addPages(onlyUnfinished, onlyUnfinished));
    }

    async #showErrors(load: () => Promise<void>): Promise<void> {
        try {
            await load();
        } catch (e) {
            console.error(e);
            await new AlertDialog("Couldn't load all badges", (e as Error).message).show();
        }
    }

    get #isBinderView(): boolean {
        return window.location.hash === "#binderview";
    }

    /** Short forms of what Steam's row says, for the rows that don't have them yet */
    #addBinderLines(): void {
        for (const node of document.querySelectorAll<HTMLElement>(".badge_row:not([data-as-binder])")) {
            node.dataset.asBinder = "";

            const stats = node.querySelector<HTMLElement>(".progress_info_bold");
            if (stats && /\d+/.test(stats.textContent ?? "")) {
                HTML.beforeEnd(
                    node.querySelector(".badge_content"),
                    `<span class="as_game_stats">${stats.innerHTML}</span>`
                );
            }

            const cards = getCollected(node);
            if (cards) {
                HTML.beforeBegin(
                    node.querySelector(".badge_progress_info"),
                    `<div class="as_badge_progress_info">${cards.collected} / ${cards.size}</div>`
                );
            }
        }
    }

    #toggleBinderView(): void {
        const mainNode = document.querySelector("div.maincontent")!;
        const isBinderView = this.#isBinderView;

        mainNode.classList.toggle("as_binder_view", isBinderView);
        this.#filters.isBinder = isBinderView;

        if (isBinderView) {
            this.#addBinderLines();

            // Triggers the loading of out-of-view badge images
            window.dispatchEvent(new Event("resize"));
        }

        // Add / Remove hash from pagination links
        for (const node of document.querySelectorAll<HTMLAnchorElement>("div.pageLinks a.pagelink, div.pageLinks a.pagebtn")) {
            node.href = isBinderView
                ? `${node.href}#binderview`
                : node.href.replace("#binderview", "");
        }
    }
}
