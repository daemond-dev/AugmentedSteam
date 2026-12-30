import AppId from "@Content/Modules/GameId/AppId";
import CardSets from "@Content/Modules/Market/CardSets";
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

/** Marks games whose cards can no longer be bought or sold */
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

    async #getGames(): Promise<BadgeGame[]> {
        const games: Map<number, BadgeGame> = new Map();
        for (const [row, appid] of this.#eachRow()) {
            if (games.has(appid) || await CardSets.isSaleEvent(appid)) {
                continue;
            }
            // The title also has a "View details" label in it
            const name = Array.from(row.querySelector(".badge_title")?.childNodes ?? [])
                .filter(node => node.nodeType === Node.TEXT_NODE)
                .map(node => node.textContent)
                .join(" ")
                .trim()
                .split(/[\t\r\n]+/)[0]! // "- Foil Badge" comes after tabs, in any language
                .replace(/\s+/g, " ")
                .trim();
            games.set(appid, {appid, name});
        }
        return Array.from(games.values());
    }

    #mark(closed: Set<number>): void {
        for (const [row, appid] of this.#eachRow()) {
            const label = row.querySelector(".as-closed-market");
            if (!closed.has(appid)) {
                label?.remove();
            } else if (!label) {
                const node = document.createElement("div");
                node.className = "as-closed-market";
                node.textContent = "Can't be bought or sold";
                node.title = "This game's cards and booster packs can no longer be bought or sold on the market.";
                row.querySelector(".badge_title_row")?.after(node);
            }
        }
    }
}
