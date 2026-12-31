import CardSets from "@Content/Modules/Market/CardSets";
import Feature from "@Content/Modules/Context/Feature";
import {eachGameRow, getBadgeName, isPastSale, isSaleName} from "@Content/Features/Community/Badges/badgeRows";
import MarketStatusBar from "@Content/Features/Community/Badges/Components/MarketStatusBar.svelte";
import Settings from "@Core/Storage/Settings.svelte";
import type CBadges from "@Content/Features/Community/Badges/CBadges";
import {mount} from "svelte";
import "./FMarketStatus.css";

export interface BadgeGame {
    appid: number,
    name: string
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

    async #getGames(): Promise<BadgeGame[]> {
        const games: Map<number, BadgeGame> = new Map();
        for (const [row, appid] of eachGameRow()) {
            if (games.has(appid) || await CardSets.isSaleEvent(appid)) {
                continue;
            }
            const name = getBadgeName(row);
            if (!isSaleName(name)) {
                games.set(appid, {appid, name});
            }
        }
        return Array.from(games.values());
    }

    /** Returns the number of badges it marked */
    #mark(closed: Set<number>): number {
        let count = 0;
        let hasChanged = false;
        for (const [row, appid] of eachGameRow()) {
            const label = row.querySelector(".as-closed-market");
            const isClosed = closed.has(appid) || isPastSale(appid, getBadgeName(row));
            hasChanged ||= row.classList.contains("as-closed-badge") !== isClosed;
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
        if (hasChanged) {
            this.context.marketsUpdateEvent.dispatch();
        }
        return count;
    }
}
