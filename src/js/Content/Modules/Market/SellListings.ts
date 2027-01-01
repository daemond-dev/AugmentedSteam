import OwnAccounts from "@Content/Modules/Market/OwnAccounts";
import LocalStorage from "@Core/Storage/LocalStorage";

const LockName = "as_sell_listings";
const Day = 24 * 60 * 60 * 1000;
const GoneAge = Day; // no saved price is older, so none can still include the copy
const ListedAge = 3 * Day; // it's only seen when the user opens the list

/** Copies of an item one account sells at one price */
export interface SeenListing {
    appid: number,
    marketHash: string,
    price: number, // what the buyer pays, in hundredths
    currency: string,
    copies: number,
    listedAfter: number, // when the list was last seen without them, 0 when it never was
    seenAt: number,
    goneAt?: number // when they were first missing, sold or removed some time before that
}

export type OwnListing = Pick<SeenListing, "appid"|"marketHash"|"price"|"currency">;

export interface OwnCopies {
    /** Copies at this price that were for sale at a time, and can be in a price that was loaded then */
    count(listing: OwnListing, time: number): number,
    /** The price of the cheapest copy that's for sale now, Infinity when there is none */
    getLowest(item: Omit<OwnListing, "price">): number
}

function getItemKey({appid, marketHash, currency}: Omit<OwnListing, "price">): string {
    return `${appid}/${marketHash}/${currency}`;
}

function getKey(listing: OwnListing): string {
    return `${listing.price}/${getItemKey(listing)}`;
}

/**
 * What the user's accounts sell and for how much, so that a copy of their own never counts as a cheaper one of somebody else.
 * A saved price can still include a copy that was sold or got another price since, so those are kept for a while too.
 */
export default class SellListings {

    /** @param isComplete False when the list has more pages. Copies that aren't on this one can still be for sale then. */
    static async save(steamId: string, listings: OwnListing[], isComplete: boolean): Promise<void> {
        const now = Date.now();
        const counts: Map<string, {listing: OwnListing, copies: number}> = new Map();
        for (const listing of listings) {
            const key = getKey(listing);
            counts.set(key, {listing, copies: (counts.get(key)?.copies ?? 0) + 1});
        }

        await navigator.locks.request(LockName, async () => {
            const all = await LocalStorage.get("sell_listings") ?? {};
            const before = all[steamId];
            const result: SeenListing[] = [];
            for (const seen of before?.listings ?? []) {
                if (seen.goneAt !== undefined) {
                    if (seen.goneAt > now - GoneAge) {
                        result.push(seen);
                    }
                    continue;
                }
                const current = counts.get(getKey(seen));
                const left = Math.min(seen.copies, current?.copies ?? 0);
                if (current) {
                    current.copies -= left;
                }
                if (left > 0) {
                    result.push({...seen, copies: left, seenAt: now});
                }
                if (left < seen.copies && (isComplete || seen.seenAt > now - ListedAge)) {
                    result.push({...seen, copies: seen.copies - left, ...isComplete ? {goneAt: now} : {}});
                }
            }
            for (const {listing: {appid, marketHash, price, currency}, copies} of counts.values()) {
                if (copies > 0) {
                    result.push({appid, marketHash, price, currency, copies, listedAfter: isComplete ? before?.savedAt ?? 0 : 0, seenAt: now});
                }
            }
            // Without a complete list, nobody knows what was missing at that time
            await LocalStorage.set("sell_listings", {...all, [steamId]: {savedAt: isComplete ? now : before?.savedAt ?? 0, listings: result}});
        });
    }

    /** Of all accounts of the user */
    static async getOwn(steamId: string): Promise<OwnCopies> {
        const names = await OwnAccounts.getNames(steamId);
        const now = Date.now();
        const seen: Map<string, SeenListing[]> = new Map();
        for (const [id, {listings}] of Object.entries(await LocalStorage.get("sell_listings") ?? {})) {
            for (const listing of names.has(id) ? listings : []) {
                if (listing.goneAt !== undefined || listing.seenAt > now - ListedAge) {
                    const key = getItemKey(listing);
                    seen.set(key, [...seen.get(key) ?? [], listing]);
                }
            }
        }
        return {
            count: (listing, time) => (seen.get(getItemKey(listing)) ?? [])
                .filter(({price, listedAfter, goneAt}) => price === listing.price && listedAfter <= time && (goneAt === undefined || goneAt >= time))
                .reduce((sum, {copies}) => sum + copies, 0),
            getLowest: item => Math.min(...(seen.get(getItemKey(item)) ?? [])
                .filter(({goneAt}) => goneAt === undefined)
                .map(({price}) => price))
        };
    }
}
