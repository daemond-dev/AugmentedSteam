import {isFromHistory} from "@Content/Modules/Community/pageTime";
import {isOld, ListAge} from "@Content/Modules/Market/age";

const MaxAge = 24 * 60 * 60 * 1000;
const KeepTime = 5000; // what's shown on the badges comes in after the page
const UserEvents = ["wheel", "touchstart", "pointerdown", "keydown"];
const CacheName = "as-badge-pages";
const TimeHeader = "x-loaded-at";
const CleanHeader = "x-clean";

export type BadgeOrder = "outbid"|"cost"|"drops"|"remain";

export interface BadgeListState {
    savedAt: number,
    order: BadgeOrder|null, // null is the order Steam sent
    onlyDrops: boolean,
    onlyDuplicates?: boolean, // these two are missing in what an older version saved
    onlyReady?: boolean,
    showFinished?: boolean, // missing in what an older version saved
    pages: number[], // whose badges were added to the list
    isComplete: boolean, // false when pages with only finished badges were left out
    badges: string[],
    top: {badge: string, offset: number}|null // the first one on the screen
}

/** The other pages of the list, when the costs of all unfinished badges on them were known */
export interface BadgeCostsLoad {
    oldest: number, // when the costs were loaded
    newest: number,
    staleAt?: number, // when the first one should be loaded again, missing in what an older version saved
    sort: string|null, // the order Steam sent the pages in
    page: number, // the one that was open
    pages: number[] // the ones that were added to it
}

export interface LoadedPage {
    text: string,
    loadedAt: number,
    isClean?: boolean // only the badges, and nothing has to be taken out of them anymore
}

function getKey(): string {
    return `as_badge_list_${location.pathname}${location.search}`;
}

/** The same for every level of a badge */
export function getBadgeKey(row: HTMLElement): string {
    return row.querySelector<HTMLAnchorElement>("a.badge_row_overlay")?.href ?? row.id;
}

const OthersKey = "as_badge_list_all";

/** Whether the user ticked the unfinished badges of all pages */
export function getShowOthers(): boolean {
    return localStorage.getItem(OthersKey) !== null;
}

export function saveShowOthers(showOthers: boolean): void {
    if (showOthers) {
        localStorage.setItem(OthersKey, "1");
    } else {
        localStorage.removeItem(OthersKey);
    }
}

const ChoicesKey = "as_badge_list_choices";

/** What the user chose in the menus, for every visit */
export interface BadgeListChoices {
    order: BadgeOrder|null,
    native: string|null, // one of Steam's own orders, it sends the list that way
    onlyDrops: boolean,
    onlyDuplicates: boolean,
    onlyReady: boolean,
    showFinished: boolean,
    isBinder: boolean
}

export function getChoices(): Partial<BadgeListChoices> {
    try {
        return JSON.parse(localStorage.getItem(ChoicesKey) ?? "{}");
    } catch (e) {
        console.error(e);
        return {};
    }
}

export function saveChoices(choices: BadgeListChoices): void {
    localStorage.setItem(ChoicesKey, JSON.stringify(choices));
}

/** How the user left the list. Only after going back to it, a link to the list starts from the top. */
export function getListState(): BadgeListState|null {
    return isFromHistory() ? readListState() : null;
}

function readListState(): BadgeListState|null {
    try {
        const state = JSON.parse(sessionStorage.getItem(getKey()) ?? "null") as BadgeListState|null;
        return state && Date.now() - state.savedAt < MaxAge ? state : null;
    } catch (e) {
        console.error(e);
        return null;
    }
}

/** A browser can keep the whole page in memory. Its list is still right then, but what's above it can change in height. */
export function keepPlaceInMemory(): void {
    window.addEventListener("pageshow", ({persisted}) => {
        const top = persisted && readListState()?.top;
        if (top) {
            keepInPlace(top);
        }
    });
}

export function saveListState(state: Omit<BadgeListState, "badges"|"savedAt"|"top">): void {
    const rows = Array.from(document.querySelectorAll<HTMLElement>(".badge_row"));
    const first = window.scrollY > 0 ? rows.find(row => row.offsetHeight > 0 && row.getBoundingClientRect().bottom > 0) : null;
    try {
        sessionStorage.setItem(getKey(), JSON.stringify({
            ...state,
            savedAt: Date.now(),
            badges: rows.map(getBadgeKey),
            top: first ? {badge: getBadgeKey(first), offset: first.getBoundingClientRect().top} : null
        } satisfies BadgeListState));
    } catch (e) {
        console.error(e);
    }
}

/** Keeps that badge where it was while the list changes, until the user does something */
export function keepInPlace({badge, offset}: {badge: string, offset: number}): void {
    const sheet = document.querySelector(".badges_sheet");
    const find = () => Array.from(document.querySelectorAll<HTMLElement>(".badge_row")).find(row => getBadgeKey(row) === badge);
    if (!sheet || !find()) {
        return;
    }
    const scroll = () => {
        let row: Element|null|undefined = find();
        // It can be hidden since, like after bidding on its cards. The next one takes its place then.
        while (row && (row as HTMLElement).offsetHeight === 0) {
            row = row.nextElementSibling;
        }
        if (row) {
            window.scrollBy({top: row.getBoundingClientRect().top - offset, behavior: "instant"});
        }
    };
    const observer = new ResizeObserver(scroll);
    const orderObserver = new MutationObserver(scroll); // sorting again can leave the list as high as it was
    const stop = () => {
        observer.disconnect();
        orderObserver.disconnect();
        for (const type of UserEvents) {
            window.removeEventListener(type, stop);
        }
    };
    history.scrollRestoration = "manual"; // the browser doesn't know the order
    for (const type of UserEvents) {
        window.addEventListener(type, stop, {passive: true});
    }
    observer.observe(sheet);
    observer.observe(document.body); // what's above the list
    orderObserver.observe(sheet, {childList: true});
    setTimeout(stop, KeepTime);
    scroll();
}

/** The other pages of the list, so going back to it doesn't ask Steam for them again. They're too big for the session storage. */
export class SavedPages {

    static async add(url: string, {text, loadedAt, isClean = false}: LoadedPage): Promise<void> {
        const cache = await caches.open(CacheName);
        await cache.put(url, new Response(text, {headers: {[TimeHeader]: String(loadedAt), ...isClean ? {[CleanHeader]: "1"} : {}}}));
    }

    static async get(url: string): Promise<LoadedPage|null> {
        const response = await (await caches.open(CacheName)).match(url);
        const loadedAt = Number(response?.headers.get(TimeHeader));
        return response && Date.now() - loadedAt < MaxAge ? {text: await response.text(), loadedAt, isClean: response.headers.has(CleanHeader)} : null;
    }

    /** Whether get() has all of them, new enough to show as they are */
    static async areFresh(urls: string[]): Promise<boolean> {
        const cache = await caches.open(CacheName);
        const pages = await Promise.all(urls.map(url => cache.match(url)));
        return pages.every(page => page && !isOld(Number(page.headers.get(TimeHeader)), Date.now(), ListAge));
    }

    /** The ones from that moment, they don't have cards the user got since */
    static async remove(loadedAt: number): Promise<void> {
        const cache = await caches.open(CacheName);
        for (const request of await cache.keys()) {
            if (Number((await cache.match(request))?.headers.get(TimeHeader)) === loadedAt) {
                await cache.delete(request);
            }
        }
    }

    /** The ones get() doesn't use anymore. The others can still be needed to go back to a list, also in another tab. */
    static async clearOld(): Promise<void> {
        const cache = await caches.open(CacheName);
        for (const request of await cache.keys()) {
            const loadedAt = Number((await cache.match(request))?.headers.get(TimeHeader));
            if (Date.now() - loadedAt >= MaxAge) {
                await cache.delete(request);
            }
        }
    }

    /** Of every account */
    static async clear(): Promise<void> {
        await caches.delete(CacheName);
    }
}
