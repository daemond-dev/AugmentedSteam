import RequestData from "@Content/Modules/Data/RequestData";
import SteamQueue from "@Content/Modules/Market/SteamQueue";
import LocalStorage from "@Core/Storage/LocalStorage";

const LockName = "as_trade_links";
const MaxAge = 10 * 60 * 1000;
const RetryAge = 24 * 60 * 60 * 1000;
const FirstAccount = 76561197960265728n;

/** With "value" the amount is in gems, and sacks count for 1,000 of them */
export type GemKind = "sacks"|"gems"|"value"|"items";

export interface GemTransfer {
    from: string, // Steam IDs
    to: string,
    kind: GemKind,
    amount: number, // for items, all of them together
    items?: Array<{hash: string, count: number}>, // Steam items by market hash
    at: number
}

export function getPartnerId(steamId: string): string {
    return String(BigInt(steamId) - FirstAccount);
}

/**
 * Gems or packs from one of the user's accounts to another, as a trade offer that the user checks and sends.
 * What to fill in is saved and isn't part of the address. A link from someone else could fill in an offer otherwise.
 */
export default class GemTransfers {

    static async open(transfer: Omit<GemTransfer, "at">): Promise<void> {
        await LocalStorage.set("gem_transfer", {...transfer, at: Date.now()});

        const url = new URL("https://steamcommunity.com/tradeoffer/new/");
        url.searchParams.set("partner", getPartnerId(transfer.to));
        const token = (await LocalStorage.get("trade_links"))?.[transfer.to]?.token;
        if (token) {
            url.searchParams.set("token", token);
        }
        // Not a link in the page, the token would be in every saved copy of it
        const link = document.createElement("a");
        link.href = url.href;
        link.target = "_blank";
        link.rel = "noopener";
        link.click();
    }

    /** Only once, and only on the page of the account it's for */
    static async take(url: URL): Promise<GemTransfer|null> {
        const transfer = await LocalStorage.get("gem_transfer");
        if (!transfer || url.pathname.replace(/\/+$/, "") !== "/tradeoffer/new" || url.searchParams.get("partner") !== getPartnerId(transfer.to)) {
            return null;
        }
        await LocalStorage.remove("gem_transfer");
        const age = Date.now() - transfer.at;
        return age >= 0 && age < MaxAge ? transfer : null;
    }

    static async canReceive(steamId: string): Promise<boolean> {
        return Boolean((await LocalStorage.get("trade_links"))?.[steamId]?.token);
    }

    private static async save(steamId: string, token: string|null): Promise<void> {
        await navigator.locks.request(LockName, async () => {
            await LocalStorage.set("trade_links", {...await LocalStorage.get("trade_links"), [steamId]: {token, loadedAt: Date.now()}});
        });
    }

    /** Accounts that aren't friends need the trade link of the other one. Steam only shows it to its owner, so each account loads its own once. */
    static async loadOwnLink(steamId: string): Promise<void> {
        const getSaved = async () => {
            const saved = (await LocalStorage.get("trade_links"))?.[steamId];
            return saved && ((saved.token && saved.loadedAt > 0) || saved.loadedAt > Date.now() - RetryAge) ? {} : null;
        };
        if (await getSaved()) {
            return;
        }
        await SteamQueue.run(async () => {
            const html = await RequestData.getText(`https://steamcommunity.com/profiles/${steamId}/tradeoffers/privacy`);
            const [, partner, token] = /\/tradeoffer\/new\/\?partner=(\d+)&(?:amp;)?token=([\w-]+)/.exec(html) ?? [];
            await this.save(steamId, token && partner === getPartnerId(steamId) ? token : null);
            return {};
        }, {getSaved});
    }

    /**
     * The user can make a new trade link, the old one then leads to an error. Steam has the same page for other errors,
     * so the link is kept and only loaded again the next time, see loadOwnLink.
     */
    static async checkLinkAgain(url: URL): Promise<void> {
        const token = url.searchParams.get("token");
        const links = await LocalStorage.get("trade_links") ?? {};
        const [steamId] = Object.entries(links).find(([, link]) => token && link.token === token) ?? [];
        if (steamId) {
            await navigator.locks.request(LockName, async () => {
                const current = await LocalStorage.get("trade_links") ?? {};
                await LocalStorage.set("trade_links", {...current, [steamId]: {token, loadedAt: 0}});
            });
        }
    }
}
