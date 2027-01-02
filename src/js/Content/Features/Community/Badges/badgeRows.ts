import {SaleAppids} from "@Content/Modules/Market/CardSets";
import AppId from "@Content/Modules/GameId/AppId";

// "Summer Sale 2026" or "Winter Collection - 2025". Its badge stays in the list long after the sale.
const SaleName = /^(?:Steam )?(Spring|Summer|Autumn|Fall|Winter) (?:Sale|Collection)(?: -)? (\d{4})$/i;
// Months after the start of that year, with some time to spare. A winter sale runs into January.
const SaleEnds: Record<string, number> = {spring: 4, summer: 7, autumn: 11, fall: 11, winter: 13};

export function isSaleName(name: string): boolean {
    return SaleName.test(name);
}

export function isPastSale(appid: number, name: string): boolean {
    const [, season, year] = name.match(SaleName) ?? [];
    return SaleAppids.includes(appid)
        || (season !== undefined && Date.now() > new Date(Number(year), SaleEnds[season.toLowerCase()]!).getTime());
}

/** Badges of games, with their app id */
export function *eachGameRow(): Generator<[HTMLElement, number]> {
    for (const row of document.querySelectorAll<HTMLElement>(".badge_row")) {
        const link = row.querySelector<HTMLAnchorElement>("a.badge_row_overlay");
        const appid = link && AppId.fromGameCardUrl(link.href);
        if (appid) {
            yield [row, appid];
        }
    }
}

export function getBadgeName(row: HTMLElement): string {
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

/** The two numbers of "3 of 5 cards collected". The total comes first in some languages. */
export function getCollected(row: HTMLElement): {collected: number, size: number}|null {
    const numbers = row.querySelector(".badge_progress_info")?.textContent?.match(/\d+/g)?.map(Number);
    return numbers?.length === 2 ? {collected: Math.min(...numbers), size: Math.max(...numbers)} : null;
}

export function isFoilBadge(row: HTMLElement): boolean {
    return new URL(row.querySelector<HTMLAnchorElement>("a.badge_row_overlay")!.href).searchParams.get("border") === "1";
}

/** With a set to collect: a badge that was never made, or one with cards for the next level */
export function isUnfinished(row: HTMLElement): boolean {
    const link = row.querySelector<HTMLAnchorElement>("a.badge_row_overlay");
    return link !== null
        && Boolean(AppId.fromGameCardUrl(link.href))
        && (row.querySelector(".badge_empty") !== null || (getCollected(row)?.collected ?? 0) > 0);
}

/** Above the list, shared by everything that has something to say about it */
export function getBadgeBar(): HTMLElement|null {
    const header = document.querySelector(".profile_badges_header");
    if (!header) {
        return null;
    }
    let bar = document.querySelector<HTMLElement>(".as-badge-bar");
    if (!bar) {
        bar = document.createElement("div");
        bar.className = "as-badge-bar";
        header.after(bar);
    }
    return bar;
}
