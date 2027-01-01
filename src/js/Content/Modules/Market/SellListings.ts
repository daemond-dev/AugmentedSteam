import {KeepAge} from "@Content/Modules/Market/age";
import {isSameAccount} from "@Content/Modules/Market/OtherAccountError";
import OwnAccounts from "@Content/Modules/Market/OwnAccounts";
import LocalStorage from "@Core/Storage/LocalStorage";

const LockName = "as_sell_listings";
const Minute = 60 * 1000;
const Hour = 60 * Minute;
const Day = 24 * Hour;
const GoneAge = KeepAge; // a saved price can be as old, and still include the copy
const MissingAge = 3 * Day; // after that it counts as gone
const ListedAge = 90 * Day; // it's only seen when the user opens that page of the list, and can stay for sale for months

/** Copies of an item one account sells at one price */
export interface SeenListing {
    appid: number,
    marketHash: string,
    price: number, // what the buyer pays, in hundredths
    currency: string,
    copies: number,
    listedAfter: number, // when the list was last seen without them, 0 when it never was
    firstSeenAt?: number, // not saved by older versions
    seenAt: number,
    page?: string, // of the list
    missingAt?: number, // when they weren't on that page anymore, they can be on another one or gone
    goneAt?: number // when they were first missing from the whole list, sold or removed some time before that
}

export type OwnListing = Pick<SeenListing, "appid"|"marketHash"|"price"|"currency">;

/** The user's copies at one price in an answer */
export interface OwnCount {
    sure: number, // seen before and after it was loaded
    possible: number, // the sure ones, and those that can have been listed or sold on the other side of that time
    isOtherAccount: boolean // none of them are of the account that's signed in
}

export interface OwnCopies {
    /** Copies at this price that can be in an answer that was loaded at a time */
    count(listing: OwnListing, time: number): OwnCount,
    /** The price of the cheapest copy that was still for sale at that time or later, Infinity when there is none */
    getLowest(item: Omit<OwnListing, "price">, time: number): number
}

export interface SavedListings {
    seenAt: number,
    unseen: number // listings on pages that weren't opened yet
}

function getItemKey({appid, marketHash, currency}: Omit<OwnListing, "price">): string {
    return `${appid}/${marketHash}/${currency}`;
}

function getKey(listing: OwnListing): string {
    return `${listing.price}/${getItemKey(listing)}`;
}

function getCopies(listings: SeenListing[]): number {
    return listings.reduce((sum, {copies}) => sum + copies, 0);
}

/**
 * What the user's accounts sell and for how much, so that a copy of their own never counts as a cheaper one of somebody else.
 * A saved price can still include a copy that was sold or got another price since, so those are kept for a while too.
 */
export default class SellListings {

    /**
     * @param listings The ones on the open page of the list
     * @param total How many there are on all pages
     * @param page Tells the pages of the list apart
     * @returns Null when another account signed in, Steam's page goes on with the listings of that one
     */
    static async save(steamId: string, listings: OwnListing[], total: number, page: string): Promise<SavedListings|null> {
        if (!await isSameAccount(steamId)) {
            return null;
        }
        const isComplete = listings.length === total;
        const counts: Map<string, {listing: OwnListing, copies: number}> = new Map();
        for (const listing of listings) {
            const key = getKey(listing);
            counts.set(key, {listing, copies: (counts.get(key)?.copies ?? 0) + 1});
        }

        return navigator.locks.request(LockName, async () => {
            const now = Date.now();
            const all = await LocalStorage.get("sell_listings") ?? {};
            const before = all[steamId];
            const saved = (before?.listings ?? [])
                .map(seen => seen.goneAt === undefined && seen.missingAt !== undefined && seen.seenAt <= now - MissingAge
                    ? {...seen, goneAt: now}
                    : seen)
                .filter(({goneAt, seenAt}) => goneAt !== undefined ? goneAt > now - GoneAge : seenAt > now - ListedAge);

            let here = saved.filter(seen => seen.goneAt === undefined && (isComplete || (seen.page === page && seen.missingAt === undefined)));
            if (!isComplete) {
                // The page's address may not tell the pages apart. With mostly other listings it's a different one, and the earlier ones still count.
                const left = new Map(Array.from(counts, ([key, {copies}]) => [key, copies]));
                let same = 0;
                for (const seen of here) {
                    const copies = Math.min(seen.copies, left.get(getKey(seen)) ?? 0);
                    left.set(getKey(seen), (left.get(getKey(seen)) ?? 0) - copies);
                    same += copies;
                }
                if (same * 2 <= Math.min(getCopies(here), listings.length)) {
                    here = [];
                }
            }

            const result = saved.filter(seen => !here.includes(seen) && (seen.goneAt !== undefined || seen.missingAt === undefined));
            const missing = saved.filter(seen => !here.includes(seen) && seen.goneAt === undefined && seen.missingAt !== undefined);
            const take = (seen: SeenListing): number => {
                const current = counts.get(getKey(seen));
                const copies = Math.min(seen.copies, current?.copies ?? 0);
                if (current) {
                    current.copies -= copies;
                }
                return copies;
            };
            const keep = (seen: SeenListing, copies: number): void => {
                const {missingAt, ...rest} = seen;
                // One that comes back can be another listing at the same price, except when the page was only drawn again
                const isSame = missingAt === undefined || (seen.page === page && missingAt > now - Minute);
                result.push({...rest, copies, page, seenAt: now, ...isSame ? {} : {firstSeenAt: now}});
            };
            for (const seen of here) {
                const copies = take(seen);
                if (copies > 0) {
                    keep(seen, copies);
                }
                if (copies < seen.copies) {
                    result.push({...seen, copies: seen.copies - copies, ...isComplete ? {goneAt: now} : {missingAt: now}});
                }
            }
            // A new listing moves the others, the last one of a page goes to the next
            for (const seen of missing) {
                const copies = take(seen);
                if (copies > 0) {
                    keep(seen, copies);
                }
                if (copies < seen.copies) {
                    result.push({...seen, copies: seen.copies - copies});
                }
            }
            for (const {listing: {appid, marketHash, price, currency}, copies} of counts.values()) {
                if (copies > 0) {
                    result.push({
                        appid, marketHash, price, currency, copies, page,
                        listedAfter: isComplete ? before?.savedAt ?? 0 : 0,
                        firstSeenAt: now,
                        seenAt: now
                    });
                }
            }

            const listed = result.filter(({goneAt, missingAt}) => goneAt === undefined && missingAt === undefined);
            const isAllSeen = getCopies(listed) === total && listed.every(({seenAt}) => seenAt > now - Hour);
            // Without a complete list, nobody knows what was missing at that time
            await LocalStorage.set("sell_listings", {...all, [steamId]: {
                savedAt: isComplete ? now : before?.savedAt ?? 0,
                listings: result.map(seen => isAllSeen && seen.missingAt !== undefined && seen.goneAt === undefined ? {...seen, goneAt: now} : seen)
            }});
            return {seenAt: now, unseen: Math.max(0, total - getCopies(listed))};
        });
    }

    /** Of all accounts of the user */
    static async getOwn(steamId: string): Promise<OwnCopies> {
        const names = await OwnAccounts.getNames(steamId);
        const now = Date.now();
        const seen: Map<string, Array<SeenListing & {isOther: boolean}>> = new Map();
        for (const [id, {listings}] of Object.entries(await LocalStorage.get("sell_listings") ?? {})) {
            for (const listing of names.has(id) ? listings : []) {
                if (listing.goneAt !== undefined || listing.seenAt > now - ListedAge) {
                    const key = getItemKey(listing);
                    seen.set(key, [...seen.get(key) ?? [], {...listing, isOther: id !== steamId}]);
                }
            }
        }
        return {
            count: (listing, time) => {
                const possible = (seen.get(getItemKey(listing)) ?? []).filter(({price, listedAfter, goneAt}) =>
                    price === listing.price && listedAfter <= time && (goneAt === undefined || goneAt >= time)
                );
                return {
                    sure: getCopies(possible.filter(({firstSeenAt, seenAt}) => (firstSeenAt ?? seenAt) <= time && seenAt >= time)),
                    possible: getCopies(possible),
                    isOtherAccount: possible.length > 0 && possible.every(({isOther}) => isOther)
                };
            },
            getLowest: (item, time) => Math.min(...(seen.get(getItemKey(item)) ?? [])
                .filter(({goneAt, seenAt}) => goneAt === undefined && seenAt >= time)
                .map(({price}) => price))
        };
    }
}
