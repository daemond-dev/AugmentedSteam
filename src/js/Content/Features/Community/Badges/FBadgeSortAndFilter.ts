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
import {getCollected} from "@Content/Features/Community/Badges/badgeRows";

export default class FBadgeSortAndFilter extends Feature<CBadges> {

    readonly #header: HTMLElement;
    #sortPage: (() => void)|null = null; // the last one chosen, when it changes with what's loaded

    constructor(context: CBadges) {
        super(context);
        this.#header = document.querySelector<HTMLElement>(".profile_badges_header")!;
    }

    override async isEnabled(): Promise<boolean> {
        return Settings.misc_community;
    }

    override async apply(): Promise<void> {
        this.#addSort();
        this.#addFilter();
        this.#addViewOptions();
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
                onoutbid: () => {
                    this.#sortPage = () => this.#sortOutbid();
                    this.#sortPage();
                },
                oncost: () => {
                    this.#sortPage = () => this.#sortBadgeRows(1, node => Number(node.dataset.asCost ?? Number.MAX_SAFE_INTEGER));
                    this.#sortPage();
                },
                ondrops: () => this.#sortAllPages(-1, (node: HTMLElement) => {
                    const dropCount = node.querySelector(".progress_info_bold");
                    if (!dropCount) { return 0; }

                    const drops = dropCount.textContent!.match(/\d+/);
                    if (!drops) { return 0; }

                    return Number(drops[0]);
                }),
                onremain: () => this.#sortAllPages(1, (node: HTMLElement) => {
                    const cards = getCollected(node);
                    return cards ? cards.size - cards.collected : Infinity;
                })
            }
        });

        this.context.bidsUpdateEvent.subscribe(() => this.#sortPage?.());
    }

    /** Only the badges that are on the page now, the others aren't worth a request for each page */
    #sortOutbid(): void {
        this.#sortBadgeRows(-1, node => Number(node.classList.contains("as-bids-outbid")));
    }

    async #sortAllPages(direction: -1|1, nodeValue: (node: HTMLElement) => number): Promise<void> {
        this.#sortPage = null;
        if (this.context.hasUnloadedPages) {
            await this.#loadAllPages();
        }
        this.#sortBadgeRows(direction, nodeValue);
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
                onall: () => {
                    for (const node of document.querySelectorAll<HTMLElement>(".badge_row")) {
                        node.style.display = "";
                    }
                },
                ondrops: async () => {
                    if (this.context.hasUnloadedPages) {
                        await this.#loadAllPages();
                    }

                    for (const node of document.querySelectorAll<HTMLElement>(".badge_row")) {
                        const stats = node.querySelector<HTMLElement>(".progress_info_bold");
                        if (!stats || !/\d+/.test(stats.textContent!)) {
                            node.style.display = "none";
                        } else if (node.querySelector(".badge_info_unlocked") && !node.querySelector(".badge_current")) {
                            node.style.display = "none";
                        }
                    }
                }
            }
        });
    }

    #addViewOptions(): void {
        mount(BadgeViewOptions, {
            target: this.#header,
            anchor: this.#header.firstElementChild ?? undefined,
            props: {
                ondefault: () => window.location.hash = "",
                onbinder: () => window.location.hash = "binderview"
            }
        });

        window.addEventListener("hashchange", () => { this.#toggleBinderView(); });
        this.#toggleBinderView();
    }

    async #loadAllPages(): Promise<void> {
        if (!this.context.hasUnloadedPages) {
            return;
        }

        const sheetNode = document.querySelector(".badges_sheet");
        if (!sheetNode) {
            return;
        }

        const pages: DocumentFragment[] = [];
        try {
            for await (const dom of this.context.eachBadgePage()) {
                pages.push(dom);
            }
        } catch (e) {
            // Keep the page links, the other badges can't be reached without them
            console.error(e);
            await new AlertDialog("Couldn't load all badges", (e as Error).message).show();
            return;
        }

        for (const dom of pages) {
            sheetNode.append(...(dom.querySelector(".badges_sheet")?.children ?? []));
        }
        if (this.#isBinderView) {
            this.#addBinderLines();
        }

        for (const node of document.querySelectorAll<HTMLElement>(".profile_paging")) {
            node.style.display = "none";
            this.context.hasUnloadedPages = false;
        }
        this.context.triggerPageUpdatedEvent(); // once, everything reads the whole list again

        const nodes = sheetNode.querySelectorAll<HTMLImageElement>("[data-delayed-image]");
        for (const img of nodes) {
            img.loading = "lazy";
            img.src = img.dataset.delayedImage!;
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
