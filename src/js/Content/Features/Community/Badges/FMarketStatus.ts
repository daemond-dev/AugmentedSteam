import AppId from "@Content/Modules/GameId/AppId";
import CardSets, {SaleAppids} from "@Content/Modules/Market/CardSets";
import Feature from "@Content/Modules/Context/Feature";
import MarketStatusBar from "@Content/Features/Community/Badges/Components/MarketStatusBar.svelte";
import Settings from "@Core/Storage/Settings.svelte";
import type CBadges from "@Content/Features/Community/Badges/CBadges";
import {mount} from "svelte";
import "./FMarketStatus.css";

export interface BadgeGame {
    appid: number,
    name: string
}

// "Summer Sale 2026". Its badge stays in the list long after the sale.
const SaleName = /^(?:Steam )?(Spring|Summer|Autumn|Fall|Winter) Sale (\d{4})$/i;
// Months after the start of that year, with some time to spare. A winter sale runs into January.
const SaleEnds: Record<string, number> = {spring: 4, summer: 7, autumn: 11, fall: 11, winter: 13};

function isPastSale(appid: number, name: string): boolean {
    const [, season, year] = name.match(SaleName) ?? [];
    return SaleAppids.includes(appid)
        || (season !== undefined && Date.now() > new Date(Number(year), SaleEnds[season.toLowerCase()]!).getTime());
}

/** Hides or marks badges whose cards can no longer be bought or sold */
export default class FMarketStatus extends Feature<CBadges> {

    override async isEnabled(): Promise<boolean> {
        return Settings.misc_community;
    }

    override async apply(): Promise<void> {
        const header = document.querySelector(".profile_badges_header");
        if (!header?.parentElement) {
            return;
        }
        mount(MarketStatusBar, {
            target: header.parentElement,
            anchor: header.nextSibling ?? undefined,
            props: {
                getGames: () => this.#getGames(),
                onmark: (closed: Set<number>) => this.#mark(closed),
                onhide: (isHidden: boolean) => document.body.classList.toggle("as-hide-closed", isHidden),
                onpage: (handler: () => void) => this.context.pageUpdateEvent.subscribe(handler)
            }
        });
    }

    *#eachRow(): Generator<[HTMLElement, number]> {
        for (const row of document.querySelectorAll<HTMLElement>(".badge_row")) {
            const link = row.querySelector<HTMLAnchorElement>("a.badge_row_overlay");
            const appid = link && AppId.fromGameCardUrl(link.href);
            if (appid) {
                yield [row, appid];
            }
        }
    }

    #getName(row: HTMLElement): string {
        // The title also has a "View details" label in it
        return Array.from(row.querySelector(".badge_title")?.childNodes ?? [])
            .filter(node => node.nodeType === Node.TEXT_NODE)
            .map(node => node.textContent)
            .join(" ")
            .trim()
            .split(/[\t\r\n]+/)[0]! // "- Foil Badge" comes after tabs, in any language
            .replace(/\s+/g, " ")
            .trim();
    }

    async #getGames(): Promise<BadgeGame[]> {
        const games: Map<number, BadgeGame> = new Map();
        for (const [row, appid] of this.#eachRow()) {
            if (games.has(appid) || await CardSets.isSaleEvent(appid)) {
                continue;
            }
            const name = this.#getName(row);
            if (!SaleName.test(name)) {
                games.set(appid, {appid, name});
            }
        }
        return Array.from(games.values());
    }

    /** Returns the number of badges it marked */
    #mark(closed: Set<number>): number {
        let count = 0;
        for (const [row, appid] of this.#eachRow()) {
            const label = row.querySelector(".as-closed-market");
            const isClosed = closed.has(appid) || isPastSale(appid, this.#getName(row));
            row.classList.toggle("as-closed-badge", isClosed);
            count += Number(isClosed);
            if (!isClosed) {
                label?.remove();
            } else if (!label) {
                const node = document.createElement("div");
                node.className = "as-closed-market";
                node.textContent = "Can't be bought or sold";
                node.title = "These cards can no longer be bought or sold on the market.";
                row.querySelector(".badge_title_row")?.after(node);
            }
        }
        return count;
    }
}
