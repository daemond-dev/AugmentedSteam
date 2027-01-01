import Feature from "@Content/Modules/Context/Feature";
import type CBadges from "@Content/Features/Community/Badges/CBadges";
import HTML from "@Core/Html/Html";
import {mount} from "svelte";
import BadgeSort from "@Content/Features/Community/Badges/Components/BadgeSort.svelte";
import BadgeFilter from "@Content/Features/Community/Badges/Components/BadgeFilter.svelte";
import BadgeViewOptions from "@Content/Features/Community/Badges/Components/BadgeViewOptions.svelte";
import "./FBadgeSortAndFilter.css";
import AlertDialog from "@Core/Modals/AlertDialog";
import Settings from "@Core/Storage/Settings.svelte";
import {
    type BadgeListState, type BadgeOrder, getBadgeKey, getListState, keepInPlace, keepPlaceInMemory, SavedPages, saveListState
} from "@Content/Features/Community/Badges/badgeListState";
import {getCollected, isUnfinished} from "@Content/Features/Community/Badges/badgeRows";

export default class FBadgeSortAndFilter extends Feature<CBadges> {

    readonly #header: HTMLElement;
    #order: BadgeOrder|null = null;
    #onlyDrops: boolean = false;
    #viewOptions: BadgeViewOptions|null = null;
    #sortPage: (() => void)|null = null; // the last one chosen, when it changes with what's loaded

    constructor(context: CBadges) {
        super(context);
        this.#header = document.querySelector<HTMLElement>(".profile_badges_header")!;
    }

    override async isEnabled(): Promise<boolean> {
        return Settings.misc_community;
    }

    override async apply(): Promise<void> {
        const state = this.context.myProfile ? getListState() : null;
        this.#order = state?.order ?? null;
        this.#onlyDrops = state?.onlyDrops ?? false;
        this.#addSort();
        this.#addFilter();
        this.#addViewOptions();
        if (!this.context.myProfile) {
            return;
        }
        keepPlaceInMemory();
        let isRestoring = state !== null;
        window.addEventListener("pagehide", () => {
            if (!isRestoring) { // what was saved before still counts then
                saveListState({
                    order: this.#order,
                    onlyDrops: this.#onlyDrops,
                    pages: this.context.addedPages,
                    isComplete: !this.context.hasUnloadedPages
                });
            }
        });
        SavedPages.clearOld().catch(e => console.error(e));
        if (state) {
            this.#restore(state).catch(e => console.error(e)).finally(() => isRestoring = false);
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
        if (state.onlyDrops) {
            this.#hideWithoutDrops();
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
            target: this.#header,
            anchor: this.#header.firstElementChild ?? undefined,
            props: {
                isOwnProfile,
                native,
                activeText,
                order: this.#order,
                onoutbid: () => this.#sort("outbid"),
                oncost: () => this.#loadPages(true).then(() => this.#sort("cost")),
                ondrops: () => this.#loadPages().then(() => this.#sort("drops")),
                onremain: () => this.#loadPages().then(() => this.#sort("remain"))
            }
        });

        this.context.bidsUpdateEvent.subscribe(() => this.#sortPage?.());
    }

    /** Finished badges without cards have nothing to buy, they're hidden in this order */
    #sortCost(): void {
        for (const row of document.querySelectorAll<HTMLElement>(".badge_row")) {
            row.classList.toggle("as-finished-badge", !isUnfinished(row));
        }
        this.#sortBadgeRows(1, node => {
            const cards = getCollected(node);
            return cards && cards.collected >= cards.size ? 0 : Number(node.dataset.asCost ?? Number.MAX_SAFE_INTEGER);
        });
        document.body.classList.add("as-hide-finished");
    }

    /** Only the badges that are on the page now, the others aren't worth a request for each page */
    #sortOutbid(): void {
        this.#sortBadgeRows(-1, node => Number(node.classList.contains("as-bids-outbid")));
    }

    #sortBadgeRows(direction: -1|1, nodeValue: (node: HTMLElement) => number): void {
        document.body.classList.remove("as-hide-finished");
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

        for (const row of badgeRows) {
            sheetNode.append(row[0]);
        }
    }

    #addFilter(): void {
        if (!this.context.myProfile) { return; }

        mount(BadgeFilter, {
            target: this.#header,
            anchor: this.#header.firstElementChild ?? undefined,
            props: {
                onlyDrops: this.#onlyDrops,
                onall: () => {
                    this.#onlyDrops = false;
                    for (const node of document.querySelectorAll<HTMLElement>(".badge_row")) {
                        node.style.display = "";
                    }
                },
                ondrops: async () => {
                    this.#onlyDrops = true;
                    await this.#loadPages();
                    this.#hideWithoutDrops();
                }
            }
        });
    }

    #hideWithoutDrops(): void {
        for (const node of document.querySelectorAll<HTMLElement>(".badge_row")) {
            const hasDrops = /\d+/.test(node.querySelector(".progress_info_bold")?.textContent ?? "");
            const isMade = node.querySelector(".badge_info_unlocked") && !node.querySelector(".badge_current");
            if (!hasDrops || isMade) {
                node.style.display = "none";
            }
        }
    }

    #addViewOptions(): void {
        this.#viewOptions = mount(BadgeViewOptions, {
            target: this.#header,
            anchor: this.#header.firstElementChild ?? undefined,
            props: {
                ondefault: () => window.location.hash = "",
                onbinder: () => window.location.hash = "binderview"
            }
        }) as BadgeViewOptions;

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
        this.#viewOptions?.update(isBinderView);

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
