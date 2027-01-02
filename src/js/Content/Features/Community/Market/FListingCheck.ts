import {mount} from "svelte";
import Feature from "@Content/Modules/Context/Feature";
import type CMarket from "@Content/Features/Community/Market/CMarket";
import {MarketPage} from "@Content/Features/Community/Market/CMarket";
import ListingChecks from "@Content/Features/Community/Market/Components/ListingChecks.svelte";
import {getOverdue, type CheckItem} from "@Content/Features/Community/Market/checkItems";
import getListingStatus, {getUnknownStatus, type ListingFacts} from "@Content/Features/Community/Market/listingStatus";
import OwnListPanel, {type Panel} from "@Content/Features/Community/Market/OwnListPanel";
import {getOwnCount, getOwnRows, getRowTexts, hasStatus, setStatus, type OwnRow} from "@Content/Features/Community/Market/ownRows";
import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
import {isOld} from "@Content/Modules/Market/age";
import CardValues from "@Content/Modules/Market/CardValues";
import {SackHash} from "@Content/Modules/Market/GemCosts";
import GemItems from "@Content/Modules/Market/GemItems";
import GemTypeValues, {isFoilHash} from "@Content/Modules/Market/GemTypeValues";
import ItemPrices from "@Content/Modules/Market/ItemPrices";
import checkListing, {isCertain, type ListingCheck, type SaleBook} from "@Content/Modules/Market/listingCheck";
import MarketBids from "@Content/Modules/Market/MarketBids";
import {getStaleAges} from "@Content/Modules/Market/marketSpeed";
import readPrice from "@Content/Modules/Market/readPrice";
import SellListings from "@Content/Modules/Market/SellListings";
import SoldCounts from "@Content/Modules/Market/SoldCounts";
import Settings from "@Core/Storage/Settings.svelte";

const CommunityAppid = 753;
const Section = "activelistings";

interface ChecksPanel extends Panel {
    update(): Promise<void>
}

interface Listing {
    row: OwnRow,
    price: number, // what the buyer pays, in hundredths
    listedAt: number|null
}

export interface ListingsSummary {
    count: number, // on this page of the list
    hasOtherPages: boolean, // the list has more than these
    outpriced: number,
    unchecked: number,
    unclear: number, // the cheaper copy can be the user's
    hasUnseen: boolean, // a cheaper copy can be on a page of the list that wasn't opened yet
    checkedAt: {oldest: number, newest: number}|null, // of the prices this goes by
    outdated: CheckItem[] // without a current answer, can have the same item several times
}

/** Shows on each of the user's listings whether somebody else sells the same item for less */
export default class FListingCheck extends Feature<CMarket> {

    #seen: string = "";

    override async isEnabled(): Promise<boolean> {
        return Settings.misc_community;
    }

    override async apply(): Promise<void> {
        if (!this.context.user.isSignedIn) {
            this.message("Not signed in");
            return;
        }
        const panel = new OwnListPanel<ChecksPanel>(this.context, MarketPage.SellListings, place => mount(ListingChecks, {
            ...place,
            props: {refresh: () => this.#refresh()}
        }) as unknown as ChecksPanel);
        const update = () => {
            panel.update();
            if (this.context.currentPage === MarketPage.SellListings && this.#isChanged()) {
                panel.panel?.update();
            }
        };
        this.context.onPageUpdate.subscribe(update, true);
        // React only replaces the text when a row gets another price
        new MutationObserver(update).observe(document.body, {characterData: true, subtree: true});
    }

    /** React draws the rows again when it likes */
    #isChanged(): boolean {
        const listings = this.#read();
        return this.#getKey(listings) !== this.#seen || listings.some(({row}) => !hasStatus(row));
    }

    #getKey(listings: Listing[]): string {
        return JSON.stringify([this.#getPage(), getOwnCount(Section), listings.map(({row: {appid, marketHash}, price}) => [appid, marketHash, price])]);
    }

    /** The address, without the language */
    #getPage(): string {
        const {pathname, search, hash} = window.location;
        const params = new URLSearchParams(search);
        params.delete("l");
        return `${pathname}?${params}${hash}`;
    }

    /** Without the rows whose price can't be read */
    #read(): Listing[] {
        return getOwnRows(Section).flatMap(row => {
            const texts = getRowTexts(row);
            // "$1.29 ($1.13)", what the buyer pays and what the user receives. Steam's usual price for the item comes after them.
            const price = texts.flatMap((text, i) => {
                const paid = /^[(（]$/.test(texts[i + 1] ?? "") ? readPrice(text) : null;
                const received = paid && readPrice(texts[i + 2] ?? "");
                return paid && received && received.amount <= paid.amount ? [paid.amount] : [];
            })[0];
            return price ? [{row, price, listedAt: this.#getDate(texts)}] : [];
        });
    }

    /** Dates are in the user's language, only the English ones can be read for certain */
    #getDate(texts: string[]): number|null {
        if (!document.documentElement.lang.startsWith("en")) {
            return null;
        }
        const date = texts.find(text => /^(?:[A-Z][a-z]{2} \d{1,2}|\d{1,2} [A-Z][a-z]{2}), \d{4}$/.test(text));
        return date ? Date.parse(date) || null : null;
    }

    /** Sends nothing */
    async #refresh(): Promise<ListingsSummary> {
        const {steamId} = this.context.user;
        const currency = CurrencyManager.storeCurrency;
        const listings = this.#read();
        const count = getOwnCount(Section);
        const rows = getOwnRows(Section).length;
        this.#seen = this.#getKey(listings);
        const list = rows === listings.length && count !== null
            ? await SellListings.save(
                steamId, listings.map(({row: {appid, marketHash}, price}) => ({appid, marketHash, price, currency})), count, this.#getPage()
            )
            : null;

        const appids = [...new Set(listings.map(({row}) => row.appid))];
        const [own, prices, cards, gems, foilGems, sack, ...details] = await Promise.all([
            SellListings.getOwn(steamId),
            ItemPrices.getKept(),
            CardValues.getKept(),
            GemItems.getGems(),
            GemTypeValues.getFoils(),
            MarketBids.getSaved(CommunityAppid, SackHash),
            ...appids.map(async appid => [appid, {
                bids: await MarketBids.getAllKept(appid),
                sales: await SoldCounts.getAllRecent(appid),
                getStaleAge: await getStaleAges(appid)
            }] as const)
        ]);
        const games = new Map(details);
        const now = Date.now();

        const summary: ListingsSummary = {count: listings.length, hasOtherPages: (count ?? 0) > rows, outpriced: 0, unchecked: 0, unclear: 0, hasUnseen: false, checkedAt: null, outdated: []};
        for (const {row, price, listedAt} of listings) {
            const {appid, marketHash} = row;
            const isSteam = appid === CommunityAppid;
            const {bids, sales, getStaleAge} = games.get(appid)!;
            const staleAge = getStaleAge(marketHash); // not the one of the bid, a steady bid says nothing about the listings
            const bid = bids[marketHash]?.currency === currency ? bids[marketHash] : null;
            const saved = isSteam ? prices[marketHash] : null;
            const game = isSteam ? cards.get(parseInt(marketHash)) : null;
            const card = game?.cards.find(({hash}) => hash === marketHash);

            const books: SaleBook[] = [];
            const bidBook = bid && {lowest: bid.lowestListing, steps: bid.listingSteps, forSale: bid.forSale ?? null, loadedAt: bid.loadedAt};
            if (bidBook) {
                books.push(bidBook);
            }
            if (saved) {
                books.push({lowest: Math.round((saved.value ?? 0) * 100), forSale: saved.forSale, loadedAt: saved.loadedAt});
            }
            if (game && card) {
                books.push({lowest: card.price, forSale: card.forSale ?? null, loadedAt: game.loadedAt});
            }

            const checkAt = (book: SaleBook, time: number): ListingCheck => checkListing(
                price, Math.min(price, own.getLowest({appid, marketHash, currency}, time)), book,
                at => own.count({appid, marketHash, price: at, currency}, time)
            );
            const checks = books.sort((a, b) => b.loadedAt - a.loadedAt).map(book => checkAt(book, book.loadedAt));
            // Only the one with the copies at each price can tell the user's own from others. An old one still does while the lowest price is the same.
            const check = checks.find(check => isCertain(check) && !isOld(check.book.loadedAt, now, staleAge)
                && (!isOld(check.book.loadedAt, now) || check.book.lowest === checks[0]!.book.lowest)) ?? checks[0];

            if (!check || !isCertain(check) || isOld(check.book.loadedAt, now, staleAge)) {
                const item: CheckItem = {
                    appid, marketHash, currency,
                    overdue: getOverdue(check && check.state !== "unsure" ? {loadedAt: check.book.loadedAt, staleAt: check.book.loadedAt + staleAge} : null, now),
                    isBeaten: check?.state === "outpriced"
                };
                // A newer price without the copies can rule out an old answer that has them
                const isRuledOut = bidBook && check?.book !== bidBook && isOld(bidBook.loadedAt, now);
                if (!bidBook || isOld(bidBook.loadedAt, now, staleAge) || isRuledOut) {
                    summary.outdated.push(item);
                } else if (list && isCertain(checkAt(bidBook, list.seenAt))) {
                    // It's from before the listing was seen. An answer from now can tell.
                    summary.outdated.push({...item, newerThan: bidBook.loadedAt});
                }
            }
            if (check && check.state !== "unsure") {
                const {loadedAt} = check.book;
                const {oldest, newest} = summary.checkedAt ?? {oldest: loadedAt, newest: loadedAt};
                summary.checkedAt = {oldest: Math.min(oldest, loadedAt), newest: Math.max(newest, loadedAt)};
            }
            summary.unchecked += Number(!check || check.state === "unsure");
            summary.unclear += Number(check?.state === "maybeOwn");
            if (check?.state === "outpriced") {
                summary.outpriced++;
                summary.hasUnseen ||= (list?.unseen ?? 0) > 0;
            }

            const facts: ListingFacts = {
                price, marketHash, currency, listedAt, staleAge,
                sales: sales[marketHash] ?? null,
                gems: isSteam ? gems[marketHash] ?? (isFoilHash(marketHash) ? foilGems.get(parseInt(marketHash)) : null) ?? null : null,
                sack: sack?.currency === currency ? sack : null
            };
            setStatus(row, check ? getListingStatus(check, facts, now) : getUnknownStatus(facts, now));
        }
        return summary;
    }
}
