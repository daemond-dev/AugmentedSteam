import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
import RequestData from "@Content/Modules/Data/RequestData";
import {requireSameAccount} from "@Content/Modules/Market/OtherAccountError";
import SteamQueue from "@Content/Modules/Market/SteamQueue";
import LocalStorage, {type LocalStorageSchema, type MarketTotals} from "@Core/Storage/LocalStorage";

const enum EventType {
    Sell = 3,
    Buy = 4
}

interface TEvent {
    listing: {
        listingid: string
    },
    purchase?: {
        // buy
        paid_amount?: string,
        paid_fee?: string,
        currencyid?: string|number,
        // sell
        received_amount?: string,
        received_currencyid?: string|number
    },
    event_type: number,
    time_event: number
}

interface TMarketHistory {
    data: {
        eResult: number,
        cTotal: number,
        rgItems: TEvent[]
    }
}

type SavedHistory = LocalStorageSchema["market_stats4"];
export type TotalsByCurrency = Record<string, MarketTotals>;

const LockName = "as_market_history";
const PageSize = 50;
const PageDelay = 2000;

/**
 * Totals of everything the user bought and sold on the market.
 * The whole history takes a lot of requests, so progress is saved after each one and only new events are loaded later.
 */
export default class MarketHistory {

    static async getSaved(steamId: string): Promise<SavedHistory|null> {
        const saved = await LocalStorage.get("market_stats4");
        return saved?.steamId === steamId
            ? saved
            : (await LocalStorage.get("market_stats_others"))?.[steamId] ?? null;
    }

    /** Loading it again takes a lot of requests, so another account's history is put aside */
    private static async save(history: SavedHistory): Promise<void> {
        const last = await LocalStorage.get("market_stats4");
        if (last && last.steamId !== history.steamId) {
            const others = await LocalStorage.get("market_stats_others");
            await LocalStorage.set("market_stats_others", {...others, [last.steamId]: last});
        }
        await LocalStorage.set("market_stats4", history);
    }

    private static fetchPage(steamId: string, offset: number, signal: AbortSignal): Promise<TMarketHistory["data"]> {
        return SteamQueue.run(async () => {
            await requireSameAccount(steamId);
            const {data} = await RequestData.getJson<TMarketHistory>(
                `https://steamcommunity.com/market/actions?q=QueryMyHistory&qp=[${offset},${PageSize}]`
            );
            if (data?.eResult !== 1) {
                throw new Error("Unsuccessful market history request");
            }
            return data;
        }, {delay: PageDelay, signal});
    }

    /** A listing can have several events */
    private static getKey(event: TEvent): string {
        return [event.listing.listingid, event.event_type, event.time_event].join("/");
    }

    /** Steam adds 2000 to the ID of a currency here */
    private static getCurrency(id: string|number|undefined): string {
        const currencyId = Number(id) % 2000;
        try {
            return CurrencyManager.currencyIdToCode(currencyId);
        } catch {
            console.warn("Market event with unknown currency", id);
            return CurrencyManager.storeCurrency;
        }
    }

    private static addTo(totals: TotalsByCurrency, currency: string, added: Partial<MarketTotals>): void {
        const sum = totals[currency] ??= {buyEvents: 0, buyTotal: 0, sellEvents: 0, sellTotal: 0};
        for (const key of Object.keys(added) as Array<keyof MarketTotals>) {
            sum[key] += added[key]!;
        }
    }

    private static addEvent(totals: TotalsByCurrency, {event_type, purchase}: TEvent): void {
        if (!purchase) {
            return;
        }
        if (event_type === EventType.Buy) {
            this.addTo(totals, this.getCurrency(purchase.currencyid), {
                buyEvents: 1,
                buyTotal: Number(purchase.paid_amount) + Number(purchase.paid_fee)
            });
        } else if (event_type === EventType.Sell) {
            this.addTo(totals, this.getCurrency(purchase.received_currencyid), {
                sellEvents: 1,
                sellTotal: Number(purchase.received_amount)
            });
        }
    }

    /**
     * @param maxPages Stops after this many requests, the next call goes on from there
     * @param onprogress Called after each request with the number of events that are loaded, and of all there are
     * @returns The totals, or null when there's more to load
     */
    static async load(
        steamId: string,
        signal: AbortSignal,
        onprogress: (loaded: number, available: number) => void,
        maxPages: number = Infinity
    ): Promise<TotalsByCurrency|null> {
        // Two tabs would load the same pages, the second one waits and then only has to check for new events
        return await navigator.locks.request(LockName, {signal}, async () => {
            const saved: SavedHistory = await this.getSaved(steamId)
                ?? {steamId, lastEvent: null, totals: {}, isComplete: false, pending: null};
            const pending = saved.pending ??= {newestEvent: null, totals: {}, loaded: 0, available: 0};

            for (let page = 0; page < maxPages; page++) {
                const {rgItems, cTotal} = await this.fetchPage(steamId, pending.loaded, signal);
                await requireSameAccount(steamId); // before it's counted
                // An empty reply must not replace what's saved
                const hasEvents = saved.lastEvent !== null || pending.newestEvent !== null;
                if (rgItems.length === 0 && (hasEvents || cTotal > 0)) {
                    throw new Error("Market history page is empty");
                }

                // Events that happened since the last request move all others down, those at the top are left for next time
                const moved = pending.newestEvent === null ? 0 : Math.max(0, cTotal - pending.available);
                pending.newestEvent ??= rgItems[0] ? this.getKey(rgItems[0]) : null;

                let isLastFound = false;
                for (const event of rgItems.slice(moved)) {
                    if (this.getKey(event) === saved.lastEvent) {
                        isLastFound = true;
                        break;
                    }
                    this.addEvent(pending.totals, event);
                }

                pending.loaded += Math.max(moved, rgItems.length);
                pending.available = cTotal;
                onprogress(Math.min(pending.loaded, cTotal), cTotal);

                const isDone = isLastFound || pending.loaded >= cTotal;
                if (isDone) {
                    if (isLastFound) {
                        for (const [currency, totals] of Object.entries(pending.totals)) {
                            this.addTo(saved.totals, currency, totals);
                        }
                    } else {
                        saved.totals = pending.totals; // that was the whole history
                    }
                    saved.lastEvent = pending.newestEvent;
                    saved.isComplete = true;
                    saved.pending = null;
                }
                await this.save(saved);
                if (isDone) {
                    return saved.totals;
                }
            }
            return null;
        });
    }
}
