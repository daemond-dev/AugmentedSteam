import type {InventoryItem} from "@Background/Modules/Inventory/_types";
import BadgeBidsBar from "@Content/Features/Community/Badges/Components/BadgeBidsBar.svelte";
import checkBadge, {isCardName, isNormalCard, type BadgeBids, type BadgeRow} from "@Content/Features/Community/Badges/badgeBids";
import {eachGameRow, getBadgeName, getCollected, isSaleName} from "@Content/Features/Community/Badges/badgeRows";
import type CBadges from "@Content/Features/Community/Badges/CBadges";
import Feature from "@Content/Modules/Context/Feature";
import BuyOrders, {type TBuyOrder} from "@Content/Modules/Market/BuyOrders";
import CardNames from "@Content/Modules/Market/CardNames";
import CardSets from "@Content/Modules/Market/CardSets";
import type {CardGame} from "@Content/Modules/Market/CardValues";
import GameMarkets from "@Content/Modules/Market/GameMarkets";
import MarketBids from "@Content/Modules/Market/MarketBids";
import OwnAccounts from "@Content/Modules/Market/OwnAccounts";
import {FreshAge} from "@Content/Modules/Market/age";
import LocalStorage from "@Core/Storage/LocalStorage";
import Settings from "@Core/Storage/Settings.svelte";
import {mount} from "svelte";
import "./FBadgeBids.css";

const CommunityAppid = 753;
const StatusClass = "as-bids-status";
const Classes = {highest: "as-bids-highest", unchecked: "as-bids-unchecked", outbid: "as-bids-outbid"};

export interface BidsSummary {
    hasBadges: boolean, // some that can still be made
    ordersAt: number|null, // when the buy orders were loaded, null when they never were
    isCurrent: boolean, // false when they're too old to show anything with
    orderRequests: number|null, // null when it isn't known how many orders there are
    unchecked: string[], // market hashes without a current bid, on badges where that decides the outline
    unnamed: CardGame[], // with an order that can be for a background
    bids: number, // badges with bids
    outbid: number,
    unmatched: number, // badges with bids whose cards don't agree with the saved items
    hasItems: boolean,
    changesAt: number // when an outline can be outdated, because something it's based on gets too old
}

/** Shows on each badge how the user's bids on its missing cards stand */
export default class FBadgeBids extends Feature<CBadges> {

    override async isEnabled(): Promise<boolean> {
        return Settings.misc_community && this.context.myProfile;
    }

    override async apply(): Promise<void> {
        const parent = document.querySelector(".profile_badges_header")?.parentElement;
        if (!parent) {
            return;
        }
        mount(BadgeBidsBar, {
            target: parent,
            anchor: parent.querySelector(":scope > .profile_paging, :scope > .badges_sheet") ?? undefined,
            props: {
                steamId: this.context.user.steamId,
                refresh: (useLatest: boolean) => this.#refresh(useLatest),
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
        const [items, bids, names, markets, sales, others] = await Promise.all([
            this.#getItems(steamId),
            MarketBids.getAllKept(CommunityAppid),
            CardNames.getSaved(),
            GameMarkets.getSaved(),
            CardSets.getSaleEvents(),
            this.#getOthers(steamId)
        ]);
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
            unnamed: [],
            bids: 0,
            outbid: 0,
            unmatched: 0,
            hasItems: items !== null,
            changesAt: orders && ordersAt ? ordersAt + FreshAge : Infinity
        };
        for (const [row, appid] of eachGameRow()) {
            let result: BadgeBids|null = null;
            const gameOrders = ordersByGame.get(appid);
            if (gameOrders || !summary.hasBadges) {
                const badge = markets.get(appid) === false || sales.has(appid) || isSaleName(getBadgeName(row)) ? null : this.#read(row, appid);
                summary.hasBadges ||= badge !== null;
                if (badge && gameOrders) {
                    const cards = names[appid];
                    result = checkBadge(badge, {
                        orders: gameOrders,
                        items: items && (items.get(appid) ?? []),
                        bids,
                        isCard: hash => isCardName(hash) ?? (cards?.includes(hash) || (cards && cards.length >= badge.size ? false : null)),
                        others
                    }, now);
                    if (result?.hasUnknownTypes && !cards) {
                        summary.unnamed.push({appid, setSize: badge.size});
                    }
                }
            }
            if (result) {
                summary.unchecked.push(...result.unchecked);
                summary.bids++;
                summary.outbid += Number(result.state === "outbid");
                summary.unmatched += Number(result.isUnmatched);
                summary.changesAt = Math.min(summary.changesAt, result.changesAt);
            }
            this.#mark(row, result);
        }
        return summary;
    }

    /** The user's normal cards by game, null when no items are saved */
    async #getItems(steamId: string): Promise<Map<number, InventoryItem[]>|null> {
        const saved = await LocalStorage.get("inventory");
        return saved?.steamId === steamId ? this.#groupByGame(saved.items.filter(isNormalCard), ({hash}) => parseInt(hash)) : null;
    }

    async #getOthers(steamId: string) {
        const orders = await OwnAccounts.getOrders(steamId);
        return new Map(Array.from(orders, ([hash, list]) => [hash, list.filter(order => order.steamId !== steamId)] as const));
    }

    #mark(row: HTMLElement, bids: BadgeBids|null): void {
        for (const [state, name] of Object.entries(Classes)) {
            row.classList.toggle(name, bids?.state === state);
        }
        let status = row.querySelector(`.${StatusClass}`);
        if (!bids) {
            status?.remove();
            return;
        }
        if (!status) {
            status = document.createElement("div");
            status.className = StatusClass;
            row.querySelector(".badge_title_row")?.after(status);
        }
        // Set again only when it changed, the list can have more than a thousand badges
        if (status.getAttribute("title") !== bids.text) {
            const text = document.createElement("span");
            text.textContent = bids.text;
            const shortText = document.createElement("span");
            shortText.className = "as-bids-short";
            shortText.textContent = bids.shortText;
            status.setAttribute("title", bids.text);
            status.replaceChildren(text, shortText);
        }
    }
}
