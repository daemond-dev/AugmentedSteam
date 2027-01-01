import type {InventorySummary} from "@Background/Modules/Inventory/_types";
import {getReloadMessage} from "@Content/Modules/Market/loadError";
import OtherAccountError from "@Content/Modules/Market/OtherAccountError";
import ErrorParser from "@Core/Errors/ErrorParser";

const PageSize = 2000;

/** The items are loaded in the background, only the text of its error gets here */
export function getItemsError(e: unknown): string {
    if (e instanceof OtherAccountError) {
        return "You signed in to another account since this page opened. Reload the page to see its cards.";
    }
    const {name, message} = ErrorParser.parse(e instanceof Error ? e.message : "");
    if (name?.endsWith("RateLimitError") && message) {
        return message;
    }
    return name?.endsWith("LoginError")
        ? "Steam says you're signed out. Sign in, then reload this page."
        : getReloadMessage() ?? "Couldn't load your inventory. Wait a minute, then try again.";
}

/**
 * About how many requests a load takes, items can have come or gone since the last one
 * @param listed Copies up for sale by market hash. They're in Steam's reply too, but not in the items.
 */
export function getItemRequests({assetCount, items}: InventorySummary, listed: Record<string, number>): number {
    // Older saved items don't have the count
    const count = assetCount ?? items.reduce((sum, {assets}) => sum + assets.length, 0)
        + Object.values(listed).reduce((sum, copies) => sum + copies, 0);
    return Math.max(1, Math.ceil(count / PageSize));
}

/** @param requests Null when nothing is saved to count with */
export function getLoadItemsText(requests: number|null): string {
    return `${requests === null ? "Load" : "Update"} inventory (${requests === null ? "1 request for every 2,000 items" : `about ${requests} ${requests === 1 ? "request" : "requests"}`})`;
}
