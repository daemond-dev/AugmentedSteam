import browser from "webextension-polyfill";
import OtherAccountError from "@Content/Modules/Market/OtherAccountError";
import {RateLimitError} from "@Content/Modules/Market/SteamQueue";

/** A page that was open while the extension was updated can't reach it anymore, waiting doesn't help */
export function getReloadMessage(): string|null {
    return browser.runtime?.id ? null : "The extension was reloaded or updated. Reload this page to go on.";
}

/** @param message Shown when there's nothing better to say about the error */
export function getLoadError(e: unknown, message: string): string {
    return getReloadMessage() ?? (e instanceof RateLimitError || e instanceof OtherAccountError ? e.message : message);
}
