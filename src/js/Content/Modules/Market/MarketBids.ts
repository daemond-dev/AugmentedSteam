import {getBidStaleAt, KeepAge} from "@Content/Modules/Market/age";
import {getStaleAges} from "@Content/Modules/Market/marketSpeed";
import RequestData from "@Content/Modules/Data/RequestData";
import MarketPageData from "@Content/Modules/Market/MarketPageData";
import CardPrices from "@Content/Modules/Market/CardPrices";
import {SackHash} from "@Content/Modules/Market/sackHash";
import SteamQueue from "@Content/Modules/Market/SteamQueue";
import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
import LocalStorage from "@Core/Storage/LocalStorage";
import {parseOrderBookResponse, type IOrderBookResponse} from "@Content/Features/Community/Inventory/Components/MarketPrices";

export interface TMarketBid {
    // in hundredths, even for currencies that don't use decimals; 0 when there are none
    amount: number,
    lowestListing: number,
    currency: string,
    // Copies, not saved by older versions
    forSale?: number,
    wanted?: number,
    // The first prices of each side with the copies at each, best price first. Not saved by older versions.
    bidSteps?: PriceStep[],
    listingSteps?: PriceStep[],
    isFilled?: boolean, // a copy was sold to it after it was loaded, see fillBid
    steadySince?: number // when this highest bid was first loaded, if every load since then found the same one
}

/** A price in hundredths and how many copies are wanted or for sale at it */
export type PriceStep = [price: number, copies: number];

const MaxSteps = 5; // of each side, a list of a thousand packs keeps them all

interface OrderBook {
    amtMaxBuyOrder: number,
    amtMinSellOrder: number,
    eCurrency: number,
    cSellOrders?: number,
    cBuyOrders?: number,
    rgCompactBuyOrders?: number[], // a price, then the copies at it, then the next price
    rgCompactSellOrders?: number[]
}

/** Nothing when the list isn't the pairs it's expected to be */
function getSteps(compact: number[]|undefined): PriceStep[]|null {
    if (!Array.isArray(compact) || compact.length % 2 !== 0 || !compact.every(value => Number.isFinite(value) && value > 0)) {
        return null;
    }
    const steps: PriceStep[] = [];
    for (let i = 0; i < compact.length && steps.length < MaxSteps; i += 2) {
        steps.push([compact[i]!, compact[i + 1]!]);
    }
    return steps;
}

/** Steam has no market page with this name */
export class ItemNotFoundError extends Error {
    constructor(marketHash: string) {
        super(`${marketHash} isn't on the market`);
        this.name = "ItemNotFoundError";
    }
}

/** A bid as it was when it was loaded, however long ago. Only for lists that show its age, never for an order or a sale. */
export interface KeptBid extends TMarketBid {
    loadedAt: number,
    staleAt: number, // when it should be loaded again
    listingStaleAt: number // the same for the listings that came with it. A bid that stays the same says nothing about those.
}

/** A Sack of Gems. Its bid can be gone while the listing still counts, the amount is 0 then. */
export interface KeptSack extends KeptBid {
    isBidGone?: boolean
}

export const BidsLock = "as_market_bids";
const MissingLock = "as_missing_items";
const MaxAge = 60 * 60 * 1000;
export const OrderMaxAge = 5 * 60 * 1000;
const SaveInterval = 60 * 1000; // for a bid that stays the same while the page keeps asking for it
const MissingAge = 24 * 60 * 60 * 1000;

/**
 * Highest buy orders and lowest listings of market items. They count as current for an hour, which keeps the number of requests down.
 * They stay saved until a newer one comes, see KeepAge.
 * Every method except getAllKept leaves out what's older than an hour.
 */
export default class MarketBids {

    private static getKey(appid: number, marketHash: string): string {
        return `${appid}/${marketHash}`;
    }

    private static parse(data: OrderBook): TMarketBid {
        const amount = Number(data.amtMaxBuyOrder) || 0;
        const lowestListing = Number(data.amtMinSellOrder) || 0;
        // Only kept when they start at the same prices as the rest of the answer
        const bidSteps = getSteps(data.rgCompactBuyOrders);
        const listingSteps = getSteps(data.rgCompactSellOrders);
        return {
            ...bidSteps && (bidSteps[0]?.[0] ?? 0) === amount ? {bidSteps} : {},
            ...listingSteps && (listingSteps[0]?.[0] ?? 0) === lowestListing ? {listingSteps} : {},
            amount,
            lowestListing,
            currency: CurrencyManager.currencyIdToCode(data.eCurrency),
            ...Number.isFinite(data.cSellOrders) ? {forSale: data.cSellOrders} : {},
            ...Number.isFinite(data.cBuyOrders) ? {wanted: data.cBuyOrders} : {}
        };
    }

    static async getSaved(appid: number, marketHash: string): Promise<TMarketBid|null> {
        const saved = (await LocalStorage.get("market_bids"))?.[this.getKey(appid, marketHash)];
        // Bids saved by an older version don't have the lowest listing
        return saved && saved.expiry > Date.now() && saved.data.lowestListing !== undefined ? saved.data : null;
    }

    static async getExpiry(appid: number, marketHash: string): Promise<number> {
        return (await LocalStorage.get("market_bids"))?.[this.getKey(appid, marketHash)]?.expiry ?? 0;
    }

    static async getAllSaved(appid: number): Promise<Record<string, TMarketBid>> {
        const now = Date.now();
        const result: Record<string, TMarketBid> = {};
        for (const [key, {data, expiry}] of Object.entries(await LocalStorage.get("market_bids") ?? {})) {
            if (key.startsWith(`${appid}/`) && expiry > now) {
                result[key.slice(`${appid}/`.length)] = data;
            }
        }
        return result;
    }

    /** Also the ones that are too old to count as current, each with the time it was loaded */
    static async getAllKept(appid: number): Promise<Record<string, KeptBid>> {
        const oldest = Date.now() - KeepAge;
        const getStaleAge = await getStaleAges(appid);
        const result: Record<string, KeptBid> = {};
        for (const [key, {data, expiry}] of Object.entries(await LocalStorage.get("market_bids") ?? {})) {
            const loadedAt = expiry - MaxAge;
            if (key.startsWith(`${appid}/`) && loadedAt > oldest && data.lowestListing !== undefined) {
                const hash = key.slice(`${appid}/`.length);
                const age = getStaleAge(hash);
                result[hash] = {...data, loadedAt, staleAt: getBidStaleAt(loadedAt, age, data.steadySince), listingStaleAt: loadedAt + age};
            }
        }
        return result;
    }

    /** A Sack of Gems, also one that's too old to count as current. Every cost on the Boosters page comes from its listing. */
    static async getKeptSack(): Promise<KeptSack|null> {
        const {[SackHash]: sack} = await this.getAllKept(753);
        if (sack) {
            return sack;
        }
        const saved = await LocalStorage.get("sack_listing");
        const loadedAt = (saved?.expiry ?? 0) - MaxAge;
        if (!saved || loadedAt <= Date.now() - KeepAge) {
            return null;
        }
        const staleAt = loadedAt + (await getStaleAges(753))(SackHash);
        return {...saved.data, amount: 0, isBidGone: true, loadedAt, staleAt, listingStaleAt: staleAt};
    }

    /** The same, up to an hour old. For what only needs the listing. */
    static async getSavedSack(): Promise<KeptSack|null> {
        const sack = await this.getKeptSack();
        return sack && sack.loadedAt + MaxAge > Date.now() ? sack : null;
    }

    /** Only while holding the lock, for a bid that's removed. The listing that came with it is still good. */
    private static async keepSackListing(key: string, {data, expiry}: {data: TMarketBid, expiry: number}): Promise<void> {
        if (key === this.getKey(753, SackHash) && data.lowestListing !== undefined) {
            const {lowestListing, currency, forSale, listingSteps} = data;
            await LocalStorage.set("sack_listing", {data: {lowestListing, currency, forSale, listingSteps}, expiry});
        }
    }

    /** Only while holding the lock */
    private static async save(appid: number, marketHash: string, data: TMarketBid, loadedAt: number): Promise<void> {
        const now = Date.now();
        const bids = Object.fromEntries(
            Object.entries(await LocalStorage.get("market_bids") ?? {}).filter(([, {expiry}]) => expiry - MaxAge > now - KeepAge)
        );
        const key = this.getKey(appid, marketHash);
        const last = bids[key];
        const isSteady = last && !last.data.isFilled && last.data.amount === data.amount && last.data.currency === data.currency;
        bids[key] = {
            data: isSteady ? {...data, steadySince: last.data.steadySince ?? last.expiry - MaxAge} : data,
            expiry: loadedAt + MaxAge
        };
        await LocalStorage.set("market_bids", bids);
        if (appid === 753) {
            await CardPrices.save({[marketHash]: data.lowestListing > 0 ? data.lowestListing : null}, data.currency, loadedAt)
                .catch(e => console.error(e)); // the bid is what was asked for
        }
    }

    /** Only while holding the lock. What an open page has from before then doesn't count anymore, in any tab. */
    private static async forget(key: string, time: number): Promise<void> {
        const forgotten = Object.entries(await LocalStorage.get("market_bids_forgotten") ?? {})
            .filter(([, forgottenAt]) => forgottenAt > Date.now() - MaxAge); // no page's bids are used for longer
        await LocalStorage.set("market_bids_forgotten", {...Object.fromEntries(forgotten), [key]: time});
    }

    private static async isForgotten(appid: number, marketHash: string, loadedAt: number): Promise<boolean> {
        return loadedAt <= ((await LocalStorage.get("market_bids_forgotten"))?.[this.getKey(appid, marketHash)] ?? 0);
    }

    /** When an order of the user is gone that could be the highest bid. What was loaded since then stays. */
    static async forgetOwn({appid, marketHash, price, currency}: {appid: number, marketHash: string, price: number, currency: string}, goneAt: number): Promise<void> {
        const isOwn = (bid: TMarketBid) => bid.amount === price && bid.currency === currency;
        const page = await this.getBook(appid, marketHash);
        const isOnPage = page !== null && page.loadedAt <= goneAt && isOwn(this.parse(page.data));
        await navigator.locks.request(BidsLock, async () => {
            const key = this.getKey(appid, marketHash);
            const {[key]: saved, ...others} = await LocalStorage.get("market_bids") ?? {};
            const isSaved = saved !== undefined && saved.expiry - MaxAge <= goneAt && isOwn(saved.data);
            if (isSaved) {
                await this.keepSackListing(key, saved);
                await LocalStorage.set("market_bids", others);
            }
            // The ones that wait for the user to switch back to that currency
            const waiting = await LocalStorage.get("market_bids_others");
            const other = waiting?.[currency]?.[key];
            if (other && other.expiry - MaxAge <= goneAt && isOwn(other.data)) {
                const {[key]: _, ...left} = waiting[currency]!;
                await LocalStorage.set("market_bids_others", {...waiting, [currency]: left});
            }
            if (isSaved || isOnPage) {
                await this.forget(key, goneAt);
            }
        });
    }

    /**
     * After a copy was sold without a confirmation. At the highest bid or less it went to the buyer with that bid,
     * and the next copy may get less. Sends nothing.
     * @param paid By the buyer, in hundredths
     */
    static async fillBid(appid: number, marketHash: string, currency: string, paid: number): Promise<void> {
        await navigator.locks.request(BidsLock, async () => {
            const key = this.getKey(appid, marketHash);
            const {[key]: saved, ...others} = await LocalStorage.get("market_bids") ?? {};
            if (!saved || saved.data.currency !== currency || saved.data.amount <= 0 || paid > saved.data.amount) {
                return;
            }
            const data = this.withoutCopy(saved.data);
            if (!data) {
                await this.keepSackListing(key, saved);
            }
            await LocalStorage.set("market_bids", data ? {...others, [key]: {...saved, data}} : others);
            await this.forget(key, Date.now());
        });
    }

    /** Null when the next bid isn't known */
    private static withoutCopy(bid: TMarketBid): TMarketBid|null {
        const [first, ...rest] = bid.bidSteps ?? [];
        if (!first) {
            return null;
        }
        const [price, copies] = first;
        const bidSteps: PriceStep[] = copies > 1 ? [[price, copies - 1], ...rest] : rest;
        const wanted = bid.wanted === undefined ? undefined : Math.max(0, bid.wanted - 1);
        if (bidSteps.length === 0 && wanted !== 0) {
            return null; // only the first prices are saved
        }
        return {...bid, steadySince: undefined, isFilled: true, bidSteps, amount: bidSteps[0]?.[0] ?? 0, ...wanted === undefined ? {} : {wanted}};
    }

    private static isBook(data: OrderBook): boolean {
        return Number.isFinite(data.amtMaxBuyOrder) && Boolean(data.eCurrency);
    }

    /** Null when what the page has was forgotten since */
    private static async getBook(appid: number, marketHash: string) {
        const page = await MarketPageData.get<OrderBook>("orderbook", appid, marketHash);
        return page && this.isBook(page.data) && !await this.isForgotten(appid, marketHash, page.loadedAt) ? page : null;
    }

    /** The page loads its order book every few seconds. The same prices are only saved again once a minute, each time writes the whole list. */
    private static async saveFromPage(appid: number, marketHash: string, bid: TMarketBid, loadedAt: number): Promise<void> {
        await navigator.locks.request(BidsLock, async () => {
            if (await this.isForgotten(appid, marketHash, loadedAt)) {
                return;
            }
            const saved = (await LocalStorage.get("market_bids"))?.[this.getKey(appid, marketHash)];
            const savedAt = (saved?.expiry ?? 0) - MaxAge;
            const isSame = !saved?.data.isFilled && saved?.data.amount === bid.amount && saved.data.lowestListing === bid.lowestListing && saved.data.currency === bid.currency;
            if (savedAt < loadedAt && (!isSame || savedAt < loadedAt - SaveInterval)) {
                await this.save(appid, marketHash, bid, loadedAt);
            }
        });
    }

    /**
     * An order book that Steam's page loaded for itself
     * @returns whether it says something else than what this page had until now
     */
    static async saveFromReply(appid: number, marketHash: string, reply: IOrderBookResponse, loadedAt: number): Promise<boolean> {
        const data = parseOrderBookResponse(reply)?.data as OrderBook|undefined;
        if (!data || !this.isBook(data) || await this.isForgotten(appid, marketHash, loadedAt)) {
            return false;
        }
        const bid = this.parse(data);
        const before = await this.getBook(appid, marketHash);
        if (before && before.loadedAt > loadedAt) {
            return false;
        }
        MarketPageData.setOrderBook(appid, marketHash, data, loadedAt);

        await this.saveFromPage(appid, marketHash, bid, loadedAt);
        return !before || JSON.stringify(this.parse(before.data)) !== JSON.stringify(bid);
    }

    /**
     * A market page comes with the order book of the item it was opened on.
     * Moving between items doesn't reload the page, so it can be older than what's saved, or too old to use.
     */
    static async getFromPage(appid: number, marketHash: string, maxAge: number = MaxAge): Promise<TMarketBid|null> {
        const page = await this.getBook(appid, marketHash);
        if (!page
            // A phone's clock for performance.now() stops while it sleeps
            || (!page.isLive && performance.now() > maxAge) || page.loadedAt + maxAge <= Date.now()) {
            return null;
        }

        const expiry = await this.getExpiry(appid, marketHash);
        if (expiry >= page.loadedAt + MaxAge) {
            const saved = await this.getSaved(appid, marketHash);
            if (saved) {
                return saved;
            }
        }

        const bid = this.parse(page.data);
        await this.saveFromPage(appid, marketHash, bid, page.loadedAt);
        return bid;
    }

    /**
     * From the page or what's saved, up to an hour old. Sends nothing.
     * @param currency Null for any
     */
    static async getLatest(appid: number, marketHash: string, currency: string|null): Promise<TMarketBid|null> {
        const bid = await this.getFromPage(appid, marketHash) ?? await this.getSaved(appid, marketHash);
        return bid && (currency === null || bid.currency === currency) ? bid : null;
    }

    /** Market hashes that Steam didn't know */
    static async getAllMissing(appid: number): Promise<Set<string>> {
        const now = Date.now();
        return new Set(Object.entries(await LocalStorage.get("missing_items") ?? {})
            .filter(([key, expiry]) => key.startsWith(`${appid}/`) && expiry > now)
            .map(([key]) => key.slice(`${appid}/`.length)));
    }

    static async saveMissing(appid: number, marketHash: string): Promise<void> {
        await navigator.locks.request(MissingLock, async () => {
            const now = Date.now();
            const missing = Object.fromEntries(
                Object.entries(await LocalStorage.get("missing_items") ?? {}).filter(([, expiry]) => expiry > now)
            );
            missing[this.getKey(appid, marketHash)] = now + MissingAge;
            await LocalStorage.set("missing_items", missing);
        });
    }

    /** A search that returns an item proves Steam knows its name, whatever an earlier answer said */
    static async forgetMissing(appid: number, marketHashes: string[]): Promise<void> {
        const keys = new Set(marketHashes.map(hash => this.getKey(appid, hash)));
        await navigator.locks.request(MissingLock, async () => {
            const missing = Object.entries(await LocalStorage.get("missing_items") ?? {});
            const left = missing.filter(([key]) => !keys.has(key));
            if (left.length < missing.length) {
                await LocalStorage.set("missing_items", Object.fromEntries(left));
            }
        });
    }

    /**
     * At most a few minutes old, for filling in an order
     * @param options.currency Ignores what was saved in a different one. A new bid can still be in another currency.
     * @param options.signal Cancels a new request while it's waiting for its turn
     */
    static async getForOrder(
        appid: number,
        marketHash: string,
        {currency, signal}: {currency?: string, signal?: AbortSignal} = {}
    ): Promise<TMarketBid> {
        const isUsable = (bid: TMarketBid|null): bid is TMarketBid => bid !== null && (!currency || bid.currency === currency);

        const page = await this.getFromPage(appid, marketHash, OrderMaxAge);
        if (isUsable(page)) {
            return page;
        }
        const expiry = await this.getExpiry(appid, marketHash);
        const isRecent = expiry - MaxAge > Date.now() - OrderMaxAge;
        const saved = isRecent ? await this.getSaved(appid, marketHash) : null;
        return isUsable(saved) ? saved : await this.fetch(appid, marketHash, {signal});
    }

    /** Always current */
    static fetch(appid: number, marketHash: string, options?: {delay?: number, signal?: AbortSignal}): Promise<TMarketBid> {
        return SteamQueue.run(() => this.request(appid, marketHash), options);
    }

    /**
     * Up to an hour old
     * @param beforeRequest Can throw to prevent the request
     * @param options.currency Ignores what was saved in a different one, null for any
     * @param options.newerThan Ignores what was loaded then or before. For a bid that a later listing rules out, see getCurrent.
     * @param options.rememberMissing For names that can be wrong, doesn't ask for the same one again within a day
     */
    static getSavedOrFetch(
        appid: number,
        marketHash: string,
        beforeRequest: (() => Promise<void>)|undefined,
        {currency, newerThan, rememberMissing = false, ...options}: {currency: string|null, newerThan?: number, rememberMissing?: boolean, delay?: number, signal?: AbortSignal}
    ): Promise<TMarketBid> {
        return SteamQueue.run(
            async () => {
                try {
                    return await this.request(appid, marketHash);
                } catch (e) {
                    if (rememberMissing && e instanceof ItemNotFoundError) {
                        await this.saveMissing(appid, marketHash);
                    }
                    throw e;
                }
            },
            {
                ...options,
                getSaved: async () => {
                    let saved = await this.getSaved(appid, marketHash);
                    if (saved && currency && saved.currency !== currency) {
                        saved = null;
                    }
                    if (saved && newerThan !== undefined && await this.getExpiry(appid, marketHash) - MaxAge <= newerThan) {
                        saved = null;
                    }
                    if (!saved && rememberMissing && (await this.getAllMissing(appid)).has(marketHash)) {
                        throw new ItemNotFoundError(marketHash);
                    }
                    if (!saved) {
                        await beforeRequest?.();
                    }
                    return saved;
                }
            }
        );
    }

    private static async request(appid: number, marketHash: string): Promise<TMarketBid> {
        const url = new URL("https://steamcommunity.com/market/orderbook");
        url.searchParams.set("q", "Load");
        url.searchParams.set("qp", JSON.stringify([appid, marketHash]));

        const orderbook = parseOrderBookResponse(await RequestData.getJson(url));
        if (!orderbook) {
            throw new ItemNotFoundError(marketHash);
        }

        const bid = this.parse(orderbook.data);
        await navigator.locks.request(BidsLock, () => this.save(appid, marketHash, bid, Date.now()));
        return bid;
    }
}
