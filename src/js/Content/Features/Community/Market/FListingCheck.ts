import {mount} from "svelte";
import Feature from "@Content/Modules/Context/Feature";
import type CMarket from "@Content/Features/Community/Market/CMarket";
import {MarketPage} from "@Content/Features/Community/Market/CMarket";
import ListingChecks from "@Content/Features/Community/Market/Components/ListingChecks.svelte";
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
import checkListing, {type ListingCheck, type SaleBook} from "@Content/Modules/Market/listingCheck";
import type {BookItem} from "@Content/Modules/Market/loadBooks";
import MarketBids from "@Content/Modules/Market/MarketBids";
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
    outpriced: number,
    unchecked: number,
    outdated: BookItem[] // without a current answer, can have the same item several times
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
        return JSON.stringify([getOwnCount(Section), listings.map(({row: {appid, marketHash}, price}) => [appid, marketHash, price])]);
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
        if (rows === listings.length && count !== null) {
            await SellListings.save(steamId, listings.map(({row: {appid, marketHash}, price}) => ({appid, marketHash, price, currency})), rows === count);
        }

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
                sales: await SoldCounts.getAllRecent(appid)
            }] as const)
        ]);
        const games = new Map(details);
        const now = Date.now();

        const summary: ListingsSummary = {count: listings.length, outpriced: 0, unchecked: 0, outdated: []};
        for (const {row, price, listedAt} of listings) {
            const {appid, marketHash} = row;
            const isSteam = appid === CommunityAppid;
            const {bids, sales} = games.get(appid)!;
            const bid = bids[marketHash]?.currency === currency ? bids[marketHash] : null;
            const saved = isSteam ? prices[marketHash] : null;
            const game = isSteam ? cards.get(parseInt(marketHash)) : null;
            const card = game?.cards.find(({hash}) => hash === marketHash);

            const books: SaleBook[] = [];
            if (bid) {
                books.push({lowest: bid.lowestListing, steps: bid.listingSteps, forSale: bid.forSale ?? null, loadedAt: bid.loadedAt});
            }
            if (saved) {
                books.push({lowest: Math.round((saved.value ?? 0) * 100), forSale: saved.forSale, loadedAt: saved.loadedAt});
            }
            if (game && card) {
                books.push({lowest: card.price, forSale: card.forSale ?? null, loadedAt: game.loadedAt});
            }

            const lowestOwn = Math.min(price, own.getLowest({appid, marketHash, currency}));
            const checks = books.sort((a, b) => b.loadedAt - a.loadedAt).map((book): ListingCheck => checkListing(
                price, lowestOwn, book, at => own.count({appid, marketHash, price: at, currency}, book.loadedAt)
            ));
            // Only the one with the copies at each price can tell the user's own from others
            const check = checks.find(({state}) => state !== "unsure") ?? checks[0];

            if (!check || check.state === "unsure" || isOld(check.book.loadedAt, now)) {
                const isCurrent = bid && !isOld(bid.loadedAt, now);
                if (!isCurrent) {
                    summary.outdated.push({appid, marketHash, currency});
                }
            }
            summary.unchecked += Number(!check || check.state === "unsure");
            summary.outpriced += Number(check?.state === "outpriced");

            const facts: ListingFacts = {
                price, marketHash, currency, listedAt,
                sales: sales[marketHash] ?? null,
                gems: isSteam ? gems[marketHash] ?? (isFoilHash(marketHash) ? foilGems.get(parseInt(marketHash)) : null) ?? null : null,
                sack: sack?.currency === currency ? sack : null
            };
            setStatus(row, check ? getListingStatus(check, facts, lowestOwn, now) : getUnknownStatus(facts, now));
        }
        return summary;
    }
}
