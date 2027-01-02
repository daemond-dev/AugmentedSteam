import CardSets from "@Content/Modules/Market/CardSets";
import Feature from "@Content/Modules/Context/Feature";
import {eachGameRow, getBadgeBar, getBadgeName, isPastSale, isSaleName} from "@Content/Features/Community/Badges/badgeRows";
import MarketStatusBar from "@Content/Features/Community/Badges/Components/MarketStatusBar.svelte";
import Settings from "@Core/Storage/Settings.svelte";
import type CBadges from "@Content/Features/Community/Badges/CBadges";
import {mount} from "svelte";
import "./FMarketStatus.css";

export interface BadgeGame {
    appid: number,
    name: string,
    url: string // of its badge page
}

/** Hides or marks badges whose cards can no longer be bought or sold */
export default class FMarketStatus extends Feature<CBadges> {

    override async isEnabled(): Promise<boolean> {
        return Settings.misc_community;
    }

    override async apply(): Promise<void> {
        const bar = getBadgeBar();
        if (!bar) {
            return;
        }
        mount(MarketStatusBar, {
            target: bar,
            props: {
                loads: this.context.myProfile ? this.context.loads : null,
                ready: this.context.restored.done,
                onready: () => this.context.marked.finish(),
                getGames: () => this.#getGames(),
                onmark: (markets: Map<number, boolean>) => this.#mark(markets),
                onpage: (handler: () => void) => this.context.pageUpdateEvent.subscribe(handler)
            }
        });
    }

    async #getGames(): Promise<BadgeGame[]> {
        const games: Map<number, BadgeGame> = new Map();
        const sales = await CardSets.getSaleEvents();
        for (const [row, appid] of eachGameRow()) {
            if (games.has(appid) || sales.has(appid)) {
                continue;
            }
            const name = getBadgeName(row);
            if (!isSaleName(name)) {
                games.set(appid, {appid, name, url: row.querySelector<HTMLAnchorElement>("a.badge_row_overlay")!.href});
            }
        }
        return Array.from(games.values());
    }

    /** Returns the number of badges it marked */
    #mark(markets: Map<number, boolean>): number {
        let count = 0;
        let hasChanged = false;
        for (const [row, appid] of eachGameRow()) {
            const label = row.querySelector(".as-closed-market");
            // A badge's background and emoticons can still be for sale when the cards of a past sale can't, so that
            // one of its items is for sale doesn't count
            const isClosed = markets.get(appid) === false || isPastSale(appid, getBadgeName(row));
            hasChanged ||= row.classList.contains("as-closed-badge") !== isClosed;
            row.classList.toggle("as-closed-badge", isClosed);
            count += Number(isClosed);
            if (!isClosed) {
                label?.remove();
            } else if (!label) {
                const node = document.createElement("div");
                node.className = "as-closed-market";
                node.textContent = "Can't be bought or sold";
                row.querySelector(".badge_title_row")?.after(node);
            }
        }
        if (hasChanged) {
            this.context.marketsUpdateEvent.dispatch();
        }
        return count;
    }
}
