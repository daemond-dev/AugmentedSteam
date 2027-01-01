import SelectorMap from "@Content/SelectorMap";
import "./ownRows.css";

const StatusClass = "as-own-status";

export interface OwnRow {
    element: HTMLElement,
    appid: number,
    marketHash: string
}

export interface StatusLine {
    text: string,
    type?: "bad"|"good"|"note"
}

/**
 * The rows of Steam's list below the tabs. Listings that wait for a confirmation are above them, those aren't for sale yet.
 * @param section The last part of the page's address
 */
export function getOwnRows(section: string): OwnRow[] {
    const tab = document.querySelector(`a[href$="/market/${section}"]`);
    if (!tab) {
        return [];
    }
    return Array.from(document.querySelectorAll<HTMLAnchorElement>(SelectorMap.market.ownRowLink)).flatMap(link => {
        const item = new URL(link.href).pathname.match(/\/market\/listings\/(\d+)\/([^/]+)/);
        return item && link.parentElement && tab.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING
            ? [{element: link.parentElement, appid: Number(item[1]), marketHash: decodeURIComponent(item[2]!)}]
            : [];
    });
}

/** The texts Steam put in a row, in order */
export function getRowTexts({element}: OwnRow): string[] {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    const texts: string[] = [];
    while (walker.nextNode()) {
        const text = walker.currentNode.nodeValue!.trim();
        if (text && !walker.currentNode.parentElement!.closest(`.${StatusClass}`)) {
            texts.push(text);
        }
    }
    return texts;
}

/** How many there are on all pages, from the number on the tab. Null when it has none. */
export function getOwnCount(section: string): number|null {
    const digits = document.querySelector(`a[href$="/market/${section}"]`)?.textContent?.replace(/\D/g, "");
    return digits ? Number(digits) : null;
}

/** The last child of the row. React only moves and removes the ones it made itself. Nothing happens when the lines are there already. */
export function setStatus({element}: OwnRow, lines: StatusLine[]): void {
    const old = element.querySelector<HTMLElement>(`:scope > .${StatusClass}`);
    if (lines.length === 0) {
        old?.remove();
        return;
    }
    const key = JSON.stringify(lines);
    if (old?.dataset.key === key) {
        return;
    }
    const status = old ?? document.createElement("div");
    status.className = StatusClass;
    status.dataset.key = key;
    status.replaceChildren(...lines.map(({text, type}) => {
        const line = document.createElement("div");
        line.textContent = text;
        if (type) {
            line.className = `as-own-${type}`;
        }
        return line;
    }));
    if (!old) {
        element.append(status);
    }
}

export function hasStatus({element}: OwnRow): boolean {
    return element.querySelector(`:scope > .${StatusClass}`) !== null;
}
