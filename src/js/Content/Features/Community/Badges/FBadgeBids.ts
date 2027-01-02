import {saveAllCosts, type AllCosts} from "@Content/Features/Community/Badges/allCosts";
import {type InventoryItem, type InventorySummary, ItemType} from "@Background/Modules/Inventory/_types";
import BadgeBidsBar from "@Content/Features/Community/Badges/Components/BadgeBidsBar.svelte";
import findCards, {canPrice, type BadgeRow} from "@Content/Features/Community/Badges/badgeCards";
import getBadgeCost, {type BadgeCost} from "@Content/Features/Community/Badges/badgeCost";
import getDuplicates, {type BadgeDuplicates} from "@Content/Features/Community/Badges/badgeDuplicates";
import checkBadge, {isCardName, isNormalCard, type BadgeBids} from "@Content/Features/Community/Badges/badgeBids";
import {eachGameRow, getBadgeBar, getBadgeName, getCardIcon, getCollected, isFoilBadge, isReady, isSaleName, isUnfinished} from "@Content/Features/Community/Badges/badgeRows";
import type CBadges from "@Content/Features/Community/Badges/CBadges";
import InventoryApiFacade from "@Content/Facades/InventoryApiFacade";
import {SavedPages} from "@Content/Features/Community/Badges/badgeListState";
import BadgeLevels, {getBadgeKey, MaxLevel, type BadgeLevelMap} from "@Content/Modules/Community/BadgeLevels";
import BadgeVisits from "@Content/Modules/Community/BadgeVisits";
import {getPageTimes} from "@Content/Modules/Community/pageTime";
import {getItemRequests, getItemsError} from "@Content/Modules/Community/itemsLoad";
import Feature from "@Content/Modules/Context/Feature";
import BuyOrders, {type TBuyOrder} from "@Content/Modules/Market/BuyOrders";
import CardNames from "@Content/Modules/Market/CardNames";
import CardSets from "@Content/Modules/Market/CardSets";
import type {CardPrice} from "@Content/Modules/Market/CardPrices";
import CardValues, {type CardGame} from "@Content/Modules/Market/CardValues";
import GameMarkets from "@Content/Modules/Market/GameMarkets";
import type {BookItem} from "@Content/Modules/Market/bookItem";
import {OrderMaxAge} from "@Content/Modules/Market/MarketBids";
import OwnAccounts from "@Content/Modules/Market/OwnAccounts";
import Purchases from "@Content/Modules/Market/Purchases";
import {isStale, ListAge, StaleAges} from "@Content/Modules/Market/age";
import {getSalesRates, getStaleAges, type GetStaleAge} from "@Content/Modules/Market/marketSpeed";
import checkOrder from "@Content/Modules/Market/orderCheck";
import {getCurrentItems, type CurrentItems} from "@Content/Modules/Market/savedMarket";
import LocalStorage from "@Core/Storage/LocalStorage";
import Settings from "@Core/Storage/Settings.svelte";
import {mount} from "svelte";
import "./FBadgeBids.css";

const CommunityAppid = 753;
const LinesClass = "as-badge-lines";
const StatusClass = "as-bids-status";
const CostClass = "as-badge-cost";
const DuplicatesClass = "as-badge-duplicates";
const Classes = {highest: "as-bids-highest", unchecked: "as-bids-unchecked", outbid: "as-bids-outbid"};

export interface TimeRange {
    oldest: number,
    newest: number
}

export interface BidsSummary {
    hasBadges: boolean, // some that can still be made
    ordersAt: number|null, // when the buy orders were loaded, null when they never were
    isCurrent: boolean, // false when they should be loaded again. What they say is shown anyway.
    orderRequests: number|null, // null when it isn't known how many orders there are
    unchecked: BookItem[], // the ones without a current bid, on badges where that decides the outline. The ones that likely changed come first.
    allBids: BookItem[], // every bid that wasn't checked a few minutes ago, in the same order
    bidsAt: TimeRange|null, // when the bids behind the outlines were loaded, null when none were
    costsAt: TimeRange|null,
    allCosts: (TimeRange & { // the last time they were known for every unfinished badge. Null when they never were, and when all those are in the list.
        staleAt: number,
        canShow: boolean // their pages are saved, so showing them sends nothing
    })|null,
    toRecord: AllCosts|null, // once all missing and old costs are loaded, null when the list has more pages
    unnamed: CardGame[], // with an order that can be for a background
    bids: number, // badges with bids
    outbid: number,
    maybeOutbid: number, // badges where that bid may not be for a missing card
    unmatched: number, // badges whose cards don't agree with what's saved
    unmatchedByAge: number, // the ones of those that are older than the user's items. Loading the items again doesn't help there.
    outdated: number, // badges that need newer items, because they don't show all their cards
    unpriced: CardGame[], // no prices were ever loaded. Only where it's known which cards are missing, here and below.
    outdatedPrices: CardGame[], // one of them should be loaded again
    itemsAt: number|null, // when the user's items were loaded, null when there are none
    itemRequests: number|null, // for loading them again, null when that isn't known
    areItemsTooMany: boolean, // they were loaded before, but there were too many to save
    hasOtherPages: boolean, // that can have unfinished badges and aren't loaded
    changesAt: number // when an outline can be outdated, because something it's based on gets too old
}

/** Shows on each badge what its missing cards cost, how the user's bids on them stand, and how many duplicates there are */
export default class FBadgeBids extends Feature<CBadges> {

    readonly #pageTimes: number[] = getPageTimes(); // the first one first
    #hasNewOutlines: boolean = false;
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
                loads: this.context.loads,
                ready: this.context.marked.done,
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
        if (!cards || cards.collected >= cards.size || isFoilBadge(row)) {
            return null;
        }
        const getIcons = (type: string) => Array.from(row.querySelectorAll<HTMLImageElement>(`.badge_progress_card.${type} img`))
            .flatMap(img => getCardIcon(img) ?? []);
        return {appid, ...cards, ownedIcons: getIcons("owned"), missingIcons: getIcons("unowned")};
    }

    /** Whether the badge can go up two levels. The cards of a sale can always make another one. */
    #canMakeTwo(appid: number, row: HTMLElement, isFoil: boolean, levels: BadgeLevelMap): boolean {
        const level = levels[getBadgeKey(appid, isFoil)]?.level;
        return isSaleName(getBadgeName(row)) || (!isFoil && level !== undefined && level + 2 <= MaxLevel);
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
        const isCurrent = useLatest ? latest !== null : await BuyOrders.getSaved(steamId, ListAge) !== null;
        await this.context.levelsSaved; // the ones on this page tell which badges were made since the items were loaded
        const [levels, inventory, getItem, names, markets, sales, others, prices, visits, purchases, getStaleAge, getRate] = await Promise.all([
            BadgeLevels.getSaved(steamId),
            this.#getInventory(steamId),
            getCurrentItems(CommunityAppid),
            CardNames.getSaved(),
            GameMarkets.getSaved(),
            CardSets.getSaleEvents(),
            this.#getOthers(steamId),
            CardValues.getKept(),
            BadgeVisits.getAll(steamId),
            Purchases.get(steamId),
            getStaleAges(CommunityAppid),
            getSalesRates(CommunityAppid)
        ]);
        const items = inventory && this.#groupByGame(inventory.items.filter(isNormalCard), ({hash}) => parseInt(hash));
        const allCards = inventory && this.#groupByGame(inventory.items.filter(({type}) => type === ItemType.TradingCard), ({hash}) => parseInt(hash));
        const itemsAt = inventory?.startedAt ?? inventory?.loadedAt ?? 0;
        const changedAt = (await LocalStorage.get("items_changed"))?.[steamId] ?? 0;
        const isCard = (hash: string, size: number): boolean|null => {
            const cards = names[parseInt(hash)];
            return isCardName(hash) ?? (cards?.includes(hash) || (cards && cards.length >= size ? false : null));
        };
        const purchasesByGame = this.#groupByGame(purchases, ({marketHash}) => parseInt(marketHash));
        const now = Date.now();
        this.#hasNewOutlines ||= this.context.areItemsKnown !== (inventory !== null);
        this.context.areItemsKnown = inventory !== null;
        const ordersByGame = this.#groupByGame(
            latest?.filter(({appid}) => appid === CommunityAppid) ?? [],
            ({marketHash}: TBuyOrder) => parseInt(marketHash)
        );

        const summary: BidsSummary = {
            hasBadges: false,
            ordersAt,
            isCurrent,
            orderRequests: latest && BuyOrders.getRequests(latest.length),
            unchecked: [],
            allBids: [],
            bidsAt: null,
            costsAt: null,
            allCosts: null,
            toRecord: null,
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
            changesAt: isCurrent && ordersAt ? ordersAt + ListAge : Infinity
        };
        const bidTimes: number[] = [];
        const costTimes: number[] = [];
        const unchecked: TBuyOrder[] = [];
        const all: TBuyOrder[] = [];
        let costsStaleAt = Infinity;
        const current: Array<{loadedAt: number, staleAt: number}> = []; // the ones that need no newer costs
        const oldPages: Set<number> = new Set(); // the same saved ones would come back after a reload
        for (const [row, appid] of eachGameRow()) {
            let result: BadgeBids|null = null;
            let cost: BadgeCost|null = null;
            let duplicates: BadgeDuplicates|null = null;
            const ownCards = allCards?.get(appid);
            if (ownCards) {
                const isFoil = isFoilBadge(row);
                const collected = getCollected(row);
                const items = ownCards.filter(item => item.isFoil === isFoil);
                const owned = new Set(items.map(({hash}) => hash));
                duplicates = getDuplicates({
                    items,
                    itemsAt,
                    itemsEndAt: inventory?.loadedAt ?? 0,
                    changedAt,
                    purchases: purchasesByGame.get(appid)?.filter(({marketHash}) =>
                        owned.has(marketHash) || (!isFoil && isCard(marketHash, collected?.size ?? Infinity) === true)) ?? [],
                    collected: collected?.collected ?? null,
                    pageAt: this.context.getRowTime(row) ?? this.#pageTimes[0]!,
                    craftedAt: levels[getBadgeKey(appid, isFoil)]?.changedAt ?? 0,
                    size: this.#canMakeTwo(appid, row, isFoil, levels) ? collected?.size ?? (isReady(row) ? owned.size : null) : null
                }, now);
            }
            const badge = markets.get(appid) === false || sales.has(appid) || isSaleName(getBadgeName(row)) ? null : this.#read(row, appid);
            if (badge) {
                summary.hasBadges = true;
                const rowTime = this.context.getRowTime(row);
                const pageTimes = rowTime === null ? this.#pageTimes : [rowTime];
                const gameOrders = ordersByGame.get(appid);
                const price = prices.get(appid);
                const cards = findCards(badge, {
                    items: items && (items.get(appid) ?? []),
                    itemsAt,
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
                // A finished badge without cards costs as much as the whole set. Only bids say that the user wants it again.
                const isWanted = isUnfinished(row) || result !== null;
                if (isWanted) {
                    cost = getBadgeCost(cards, price ?? null, hash => this.#getPrice(getItem(hash).listing), getStaleAge, hash => getItem(hash).bid, getRate, names[appid] ?? [], now);
                }
                const isPriced = isWanted && cards.missing > 0 && canPrice(cards, now);
                const costAt = cost?.loadedAt ?? price?.loadedAt ?? null;
                const staleAt = cost?.staleAt ?? price?.staleAt ?? 0;
                if (result?.hasUnknownTypes && !names[appid]) {
                    summary.unnamed.push({appid, setSize: badge.size});
                }
                if (isPriced && (costAt === null || isStale({staleAt}, now))) {
                    summary[costAt === null ? "unpriced" : "outdatedPrices"].push({appid, setSize: badge.size});
                }
                if (isPriced && costAt !== null) {
                    costTimes.push(costAt);
                    costsStaleAt = Math.min(costsStaleAt, staleAt);
                    if (!isStale({staleAt}, now)) {
                        current.push({loadedAt: costAt, staleAt});
                    }
                }
                const need = result?.needsItems ?? (isWanted && !canPrice(cards, now) ? cards.state as "age"|"page" : null);
                summary.unmatched += Number(need === "page");
                if (need === "page" && (inventory?.loadedAt ?? 0) > pageTimes[0]!) {
                    summary.unmatchedByAge++;
                    if (rowTime !== null) {
                        oldPages.add(rowTime);
                    }
                }
                summary.outdated += Number(need === "age");
                summary.changesAt = Math.min(summary.changesAt, cost?.changesAt ?? Infinity, cards.changesAt);
            }
            if (result) {
                unchecked.push(...result.unchecked);
                all.push(...result.orders);
                bidTimes.push(...result.checkedAt);
                summary.bids++;
                summary.outbid += Number(result.state === "outbid");
                summary.maybeOutbid += Number(result.isMaybeOutbid);
                summary.changesAt = Math.min(summary.changesAt, result.changesAt);
            }
            this.#mark(row, result, cost, duplicates);
        }
        if (this.#hasNewOutlines) {
            this.#hasNewOutlines = false;
            this.context.outlinesUpdateEvent.dispatch();
        }
        const bids = this.#sortBids(all, getItem, getStaleAge, now);
        const toCheck = new Set(unchecked.map(({marketHash}) => marketHash));
        summary.unchecked = bids.filter(({marketHash}) => toCheck.has(marketHash));
        summary.allBids = bids.filter(({newerThan}) => newerThan === undefined || newerThan <= now - OrderMaxAge);
        for (const loadedAt of oldPages) {
            await SavedPages.remove(loadedAt).catch(e => console.error(e));
        }
        summary.bidsAt = this.#getRange(bidTimes);
        summary.costsAt = this.#getRange(costTimes);
        if (this.context.listPages) {
            const times = this.#getRange(current.map(({loadedAt}) => loadedAt));
            summary.toRecord = {
                list: this.context.listPages,
                known: times && {...times, staleAt: Math.min(...current.map(({staleAt}) => staleAt))}
            };
        }
        summary.allCosts = await this.#updateAllCosts(steamId, summary, costsStaleAt).catch(e => {
            console.error(e);
            return null;
        });
        return summary;
    }

    /** The list starts with one page again when it's opened the next time. This remembers that the others were loaded. */
    async #updateAllCosts(steamId: string, {costsAt, unpriced, outdatedPrices, hasOtherPages}: BidsSummary, staleAt: number): Promise<BidsSummary["allCosts"]> {
        if (hasOtherPages) {
            const last = (await LocalStorage.get("badge_costs"))?.[steamId];
            return last ? {oldest: last.oldest, newest: last.newest, staleAt: last.staleAt ?? last.oldest + StaleAges.daily, canShow: await this.context.canShowSaved(last)} : null;
        }
        const list = this.context.listPages;
        if (list && costsAt && unpriced.length === 0 && outdatedPrices.length === 0) {
            await saveAllCosts(steamId, {...costsAt, staleAt, ...list});
        }
        return null;
    }

    /**
     * The ones that were never checked come first, then those that are old for how often the item sells.
     * A bid that's known to be beaten usually still is, so those come last.
     */
    #sortBids(orders: TBuyOrder[], getItem: CurrentItems, getStaleAge: GetStaleAge, now: number): BookItem[] {
        return orders.map(order => {
            const {bid, outdatedBidAt} = getItem(order.marketHash);
            return {
                item: {...order, newerThan: outdatedBidAt ?? bid?.loadedAt},
                isOutbid: bid !== null && checkOrder(order, {bid}).outbid !== null,
                age: bid ? (now - bid.loadedAt) / Math.max(getStaleAge(order.marketHash), bid.staleAt - bid.loadedAt) : Infinity
            };
        }).sort((a, b) => Number(a.isOutbid) - Number(b.isOutbid) || (a.age === b.age ? 0 : b.age - a.age)).map(({item}) => item);
    }

    #getPrice(listing: ReturnType<CurrentItems>["listing"]): CardPrice|null {
        return listing?.loadedAt ? {price: listing.price, loadedAt: listing.loadedAt} : null;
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

    #mark(row: HTMLElement, bids: BadgeBids|null, cost: BadgeCost|null, duplicates: BadgeDuplicates|null): void {
        // To sort by, and because a badge with bids doesn't count as finished
        const standing = bids && (bids.state ?? (bids.isMaybeOutbid ? "maybe" : ""));
        this.#hasNewOutlines ||= row.classList.contains(Classes.highest) !== (bids?.state === "highest")
            || (row.dataset.asBids === undefined) !== (standing === null);
        if (standing === null) {
            delete row.dataset.asBids;
        } else {
            row.dataset.asBids = standing;
        }
        const free = duplicates ? String(duplicates.free) : undefined;
        this.#hasNewOutlines ||= row.dataset.asFreeDuplicates !== free;
        if (free === undefined) {
            delete row.dataset.asFreeDuplicates;
        } else {
            row.dataset.asFreeDuplicates = free;
        }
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
        if (!bids && !cost && !duplicates) {
            if (lines) {
                lines.remove();
                link?.removeAttribute("title");
            }
            return;
        }
        // Set again only when it changed, the list can have more than a thousand badges
        const title = [cost?.text, bids?.text, duplicates?.text].filter(text => text).join("\n");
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
            bids && this.#createLine(StatusClass, bids.text, [bids.shortText]),
            duplicates && this.#createLine(DuplicatesClass, duplicates.text, [duplicates.shortText])
        ].filter(line => line !== null));
        lines.dataset.short = String((cost?.shortTexts.length ?? 0) + Number(bids !== null) + Number(duplicates !== null)); // for the height in the binder view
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
