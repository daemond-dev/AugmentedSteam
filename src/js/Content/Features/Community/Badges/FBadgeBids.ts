import type {InventoryItem, InventorySummary} from "@Background/Modules/Inventory/_types";
import BadgeBidsBar from "@Content/Features/Community/Badges/Components/BadgeBidsBar.svelte";
import findCards, {type BadgeRow} from "@Content/Features/Community/Badges/badgeCards";
import getBadgeCost, {type BadgeCost} from "@Content/Features/Community/Badges/badgeCost";
import checkBadge, {isCardName, isNormalCard, type BadgeBids} from "@Content/Features/Community/Badges/badgeBids";
import {eachGameRow, getBadgeBar, getBadgeName, getCollected, isSaleName, isUnfinished} from "@Content/Features/Community/Badges/badgeRows";
import type CBadges from "@Content/Features/Community/Badges/CBadges";
import InventoryApiFacade from "@Content/Facades/InventoryApiFacade";
import BadgeVisits from "@Content/Modules/Community/BadgeVisits";
import {getPageTimes} from "@Content/Modules/Community/pageTime";
import {getItemRequests, getItemsError} from "@Content/Modules/Community/itemsLoad";
import Feature from "@Content/Modules/Context/Feature";
import BuyOrders, {type TBuyOrder} from "@Content/Modules/Market/BuyOrders";
import CardNames from "@Content/Modules/Market/CardNames";
import CardSets from "@Content/Modules/Market/CardSets";
import CardValues, {type CardGame, type PricedCard} from "@Content/Modules/Market/CardValues";
import GameMarkets from "@Content/Modules/Market/GameMarkets";
import type {BookItem} from "@Content/Modules/Market/loadBooks";
import OwnAccounts from "@Content/Modules/Market/OwnAccounts";
import Purchases from "@Content/Modules/Market/Purchases";
import {FreshAge, isOld} from "@Content/Modules/Market/age";
import {getCurrentItems, type CurrentItems} from "@Content/Modules/Market/savedMarket";
import LocalStorage from "@Core/Storage/LocalStorage";
import Settings from "@Core/Storage/Settings.svelte";
import {mount} from "svelte";
import "./FBadgeBids.css";

const CommunityAppid = 753;
const LinesClass = "as-badge-lines";
const StatusClass = "as-bids-status";
const CostClass = "as-badge-cost";
const Classes = {highest: "as-bids-highest", unchecked: "as-bids-unchecked", outbid: "as-bids-outbid"};

export interface TimeRange {
    oldest: number,
    newest: number
}

export interface BidsSummary {
    hasBadges: boolean, // some that can still be made
    ordersAt: number|null, // when the buy orders were loaded, null when they never were
    isCurrent: boolean, // false when they're too old to show anything with
    orderRequests: number|null, // null when it isn't known how many orders there are
    unchecked: BookItem[], // the ones without a current bid, on badges where that decides the outline
    bidsAt: TimeRange|null, // when the bids behind the outlines were loaded, null when none were
    costsAt: TimeRange|null,
    allCosts: (TimeRange & { // the last time they were known for every unfinished badge. Null when they never were, and when all those are in the list.
        canShow: boolean // their pages are saved, so showing them sends nothing
    })|null,
    unnamed: CardGame[], // with an order that can be for a background
    bids: number, // badges with bids
    outbid: number,
    maybeOutbid: number, // badges where that bid may not be for a missing card
    unmatched: number, // badges whose cards don't agree with what's saved
    unmatchedByAge: number, // the ones of those that are older than the user's items. Loading the items again doesn't help there.
    outdated: number, // badges that need newer items, because they don't show all their cards
    unpriced: CardGame[], // no prices were loaded in the last day. Only where it's known which cards are missing, here and below.
    outdatedPrices: CardGame[], // loaded more than an hour ago
    itemsAt: number|null, // when the user's items were loaded, null when there are none
    itemRequests: number|null, // for loading them again, null when that isn't known
    areItemsTooMany: boolean, // they were loaded before, but there were too many to save
    hasOtherPages: boolean, // that can have unfinished badges and aren't loaded
    changesAt: number // when an outline can be outdated, because something it's based on gets too old
}

/** Shows on each badge what its missing cards cost, and how the user's bids on them stand */
export default class FBadgeBids extends Feature<CBadges> {

    readonly #pageTimes: number[] = getPageTimes(); // the first one first
    #loaded: InventorySummary|null = null; // on this page, they can be too many to save

    override async isEnabled(): Promise<boolean> {
        return Settings.misc_community && this.context.myProfile;
    }

    override async apply(): Promise<void> {
        const bar = getBadgeBar();
        if (!bar) {
            return;
        }
        mount(BadgeBidsBar, {
            target: bar,
            anchor: bar.firstChild ?? undefined,
            props: {
                steamId: this.context.user.steamId,
                loadPages: () => this.context.addPages(true, true),
                refresh: (useLatest: boolean) => this.#refresh(useLatest),
                loadItems: () => this.#loadItems(),
                onchange: (handler: () => void) => {
                    this.context.pageUpdateEvent.subscribe(handler);
                    this.context.marketsUpdateEvent.subscribe(handler);
                },
                onloaded: () => this.context.bidsUpdateEvent.dispatch()
            }
        });
    }

    /** Null for foil badges, and for those that are finished */
    #read(row: HTMLElement, appid: number): BadgeRow|null {
        const cards = getCollected(row);
        const url = row.querySelector<HTMLAnchorElement>("a.badge_row_overlay")!.href;
        if (!cards || cards.collected >= cards.size || new URL(url).searchParams.get("border") === "1") {
            return null;
        }
        const getIcons = (type: string) => Array.from(row.querySelectorAll<HTMLImageElement>(`.badge_progress_card.${type} img`))
            .flatMap(img => (img.dataset.delayedImage ?? img.src).match(/\/economy\/image\/([^/?]+)/)?.[1] ?? []);
        return {appid, ...cards, ownedIcons: getIcons("owned"), missingIcons: getIcons("unowned")};
    }

    #groupByGame<T>(list: T[], getAppid: (value: T) => number): Map<number, T[]> {
        const games: Map<number, T[]> = new Map();
        for (const value of list) {
            const appid = getAppid(value);
            const game = games.get(appid);
            game ? game.push(value) : games.set(appid, [value]);
        }
        return games;
    }

    /**
     * Sends nothing. Everything saved is read once, however long the list is.
     * @param useLatest The orders were just loaded, they count even if one was placed meanwhile
     */
    async #refresh(useLatest: boolean): Promise<BidsSummary> {
        const {steamId} = this.context.user;
        const [latest, ordersAt] = await Promise.all([BuyOrders.getLatest(steamId), BuyOrders.getLoadedAt(steamId)]);
        const orders = useLatest ? latest : await BuyOrders.getSaved(steamId);
        const [inventory, getItem, names, markets, sales, others, prices, visits, purchases] = await Promise.all([
            this.#getInventory(steamId),
            getCurrentItems(CommunityAppid),
            CardNames.getSaved(),
            GameMarkets.getSaved(),
            CardSets.getSaleEvents(),
            this.#getOthers(steamId),
            CardValues.getKept(),
            BadgeVisits.getAll(steamId),
            Purchases.get(steamId)
        ]);
        const items = inventory && this.#groupByGame(inventory.items.filter(isNormalCard), ({hash}) => parseInt(hash));
        const isCard = (hash: string, size: number): boolean|null => {
            const cards = names[parseInt(hash)];
            return isCardName(hash) ?? (cards?.includes(hash) || (cards && cards.length >= size ? false : null));
        };
        const purchasesByGame = this.#groupByGame(purchases, ({marketHash}) => parseInt(marketHash));
        const now = Date.now();
        const ordersByGame = this.#groupByGame(
            orders?.filter(({appid}) => appid === CommunityAppid) ?? [],
            ({marketHash}: TBuyOrder) => parseInt(marketHash)
        );

        const summary: BidsSummary = {
            hasBadges: false,
            ordersAt,
            isCurrent: orders !== null,
            orderRequests: latest && BuyOrders.getRequests(latest.length),
            unchecked: [],
            bidsAt: null,
            costsAt: null,
            allCosts: null,
            unnamed: [],
            bids: 0,
            outbid: 0,
            maybeOutbid: 0,
            unmatched: 0,
            unmatchedByAge: 0,
            outdated: 0,
            unpriced: [],
            outdatedPrices: [],
            itemsAt: inventory?.loadedAt ?? null,
            itemRequests: inventory && getItemRequests(inventory, (await LocalStorage.get("listed_items"))?.[steamId]?.items ?? {}),
            hasOtherPages: this.context.hasUnloadedUnfinished,
            areItemsTooMany: !inventory && (await LocalStorage.get("inventory_counts"))?.steamId === steamId,
            changesAt: orders && ordersAt ? ordersAt + FreshAge : Infinity
        };
        const bidTimes: number[] = [];
        const costTimes: number[] = [];
        for (const [row, appid] of eachGameRow()) {
            let result: BadgeBids|null = null;
            let cost: BadgeCost|null = null;
            const badge = markets.get(appid) === false || sales.has(appid) || isSaleName(getBadgeName(row)) ? null : this.#read(row, appid);
            if (badge) {
                summary.hasBadges = true;
                const rowTime = this.context.getRowTime(row);
                const pageTimes = rowTime === null ? this.#pageTimes : [rowTime];
                const gameOrders = ordersByGame.get(appid);
                const price = prices.get(appid);
                const cards = findCards(badge, {
                    items: items && (items.get(appid) ?? []),
                    itemsAt: inventory?.startedAt ?? inventory?.loadedAt ?? 0,
                    visit: visits.get(appid) ?? null,
                    // What isn't a card for certain only counts when the page agrees with it, like an order that's gone
                    purchases: purchasesByGame.get(appid)?.flatMap(purchase => {
                        const isKnown = isCard(purchase.marketHash, badge.size);
                        return isKnown === false ? [] : [{...purchase, isCertain: purchase.isCertain && isKnown === true}];
                    }) ?? [],
                    pageTimes
                }, now);
                if (gameOrders) {
                    result = checkBadge({orders: gameOrders, cards, getBid: hash => getItem(hash).bid, isCard: hash => isCard(hash, badge.size), others}, now);
                }
                // A finished badge without cards costs as much as the whole set, and nothing says the user wants it again
                const isWanted = isUnfinished(row);
                if (price && isWanted) {
                    cost = getBadgeCost(cards, {...price, cards: this.#getListed(price, names[appid] ?? [], getItem)}, names[appid] ?? [], now);
                }
                if (result?.hasUnknownTypes && !names[appid]) {
                    summary.unnamed.push({appid, setSize: badge.size});
                }
                if (isWanted && cards.state === "certain" && cards.missing > 0 && (!price || isOld(price.loadedAt, now))) {
                    summary[price ? "outdatedPrices" : "unpriced"].push({appid, setSize: badge.size});
                }
                if (isWanted && cards.state === "certain" && cards.missing > 0 && price) {
                    costTimes.push(price.loadedAt);
                }
                const need = result?.needsItems ?? (isWanted && cards.state !== "certain" ? cards.state : null);
                summary.unmatched += Number(need === "page");
                summary.unmatchedByAge += Number(need === "page" && (inventory?.loadedAt ?? 0) > pageTimes[0]!);
                summary.outdated += Number(need === "age");
                summary.changesAt = Math.min(summary.changesAt, cost?.changesAt ?? Infinity, cards.changesAt);
            }
            if (result) {
                summary.unchecked.push(...result.unchecked.map(order => ({...order, newerThan: getItem(order.marketHash).outdatedBidAt ?? undefined})));
                bidTimes.push(...result.checkedAt);
                summary.bids++;
                summary.outbid += Number(result.state === "outbid");
                summary.maybeOutbid += Number(result.isMaybeOutbid);
                summary.changesAt = Math.min(summary.changesAt, result.changesAt);
            }
            this.#mark(row, result, cost);
        }
        summary.bidsAt = this.#getRange(bidTimes);
        summary.costsAt = this.#getRange(costTimes);
        summary.allCosts = await this.#updateAllCosts(steamId, summary).catch(e => {
            console.error(e);
            return null;
        });
        return summary;
    }

    /** The list starts with one page again when it's opened the next time. This remembers that the others were loaded. */
    async #updateAllCosts(steamId: string, {costsAt, unpriced, outdatedPrices, hasOtherPages}: BidsSummary): Promise<BidsSummary["allCosts"]> {
        if (hasOtherPages) {
            const last = (await LocalStorage.get("badge_costs"))?.[steamId];
            return last ? {oldest: last.oldest, newest: last.newest, canShow: await this.context.canShowSaved(last)} : null;
        }
        const list = this.context.listPages;
        if (list && costsAt && unpriced.length === 0 && outdatedPrices.length === 0) {
            await LocalStorage.set("badge_costs", {...await LocalStorage.get("badge_costs"), [steamId]: {...costsAt, ...list}});
        }
        return null;
    }

    /** The prices of the game's search, or what was loaded about one of its cards since then */
    #getListed(price: {cards: PricedCard[], loadedAt: number}, names: string[], getItem: CurrentItems): PricedCard[] {
        return Array.from(new Set([...price.cards.map(({hash}) => hash), ...names])).flatMap(hash => {
            const {listing} = getItem(hash);
            return listing?.price && listing.loadedAt && listing.loadedAt >= price.loadedAt ? [{hash, price: listing.price}] : [];
        });
    }

    #getRange(times: number[]): TimeRange|null {
        return times.length > 0 ? {oldest: Math.min(...times), newest: Math.max(...times)} : null;
    }

    async #getInventory(steamId: string): Promise<InventorySummary|null> {
        const saved = await LocalStorage.get("inventory");
        return saved?.steamId === steamId && saved.loadedAt >= (this.#loaded?.loadedAt ?? 0) ? saved : this.#loaded;
    }

    /**
     * One request for every 2,000 items
     * @throws with a message for the user
     */
    async #loadItems(): Promise<void> {
        try {
            this.#loaded = await InventoryApiFacade.getItems(this.context.user.steamId, true);
        } catch (e) {
            console.error(e);
            throw new Error(getItemsError(e));
        }
    }

    async #getOthers(steamId: string) {
        const orders = await OwnAccounts.getOrders(steamId);
        return new Map(Array.from(orders, ([hash, list]) => [hash, list.filter(order => order.steamId !== steamId)] as const));
    }

    #mark(row: HTMLElement, bids: BadgeBids|null, cost: BadgeCost|null): void {
        for (const [state, name] of Object.entries(Classes)) {
            row.classList.toggle(name, bids?.state === state);
        }
        // To sort by, the ones with a card that has no price come after the others
        const order = cost && String((cost.unpriced > 0 ? 1e9 : 0) + cost.amount);
        if (order === null) {
            delete row.dataset.asCost;
        } else if (row.dataset.asCost !== order) {
            row.dataset.asCost = order;
        }

        // Steam's link covers the whole badge, a title on anything under it never shows
        const link = row.querySelector<HTMLElement>("a.badge_row_overlay");
        let lines = row.querySelector<HTMLElement>(`.${LinesClass}`);
        if (!bids && !cost) {
            if (lines) {
                lines.remove();
                link?.removeAttribute("title");
            }
            return;
        }
        // Set again only when it changed, the list can have more than a thousand badges
        const title = [cost?.text, bids?.text].filter(text => text).join("\n");
        if (lines && link?.title === title) {
            return;
        }
        if (!lines) {
            lines = document.createElement("div");
            lines.className = LinesClass;
            row.querySelector(".badge_title_row")?.after(lines);
        }
        link?.setAttribute("title", title);
        lines.replaceChildren(...[
            cost && this.#createLine(CostClass, cost.text, cost.shortTexts),
            bids && this.#createLine(StatusClass, bids.text, [bids.shortText])
        ].filter(line => line !== null));
        lines.dataset.short = String((cost?.shortTexts.length ?? 0) + Number(bids !== null)); // for the height in the binder view
    }

    #createLine(className: string, text: string, shortTexts: string[]): HTMLElement {
        const line = document.createElement("div");
        line.className = className;
        const full = document.createElement("span");
        full.textContent = text;
        line.append(full, ...shortTexts.map(shortText => {
            const short = document.createElement("span");
            short.className = "as-badge-short";
            short.textContent = shortText;
            return short;
        }));
        return line;
    }
}
