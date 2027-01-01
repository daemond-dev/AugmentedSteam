import LocalStorage from "@Core/Storage/LocalStorage";

/** Steam answers for whoever is signed in now, which can be someone else than when this page was opened */
export default class OtherAccountError extends Error {

    constructor() {
        super("You signed in to another account since this page opened. Reload the page, then try again.");
        this.name = "OtherAccountError";
    }
}

/**
 * Before a request without a Steam ID, and before its answer is saved for this account.
 * Every page saves who it was opened with. A page without a sign-in saves "0", the store and the community each have their own.
 */
export async function requireSameAccount(steamId: string): Promise<void> {
    if (!await isSameAccount(steamId)) {
        throw new OtherAccountError();
    }
}

/** For what Steam's own page loads. It keeps loading after someone else signed in. */
export async function isSameAccount(steamId: string): Promise<boolean> {
    const current = await LocalStorage.get("cachedUser");
    return !current || current === "0" || current === steamId;
}

/** `login` alone can still be the account from before, only Steam's older pages change it */
export async function getCurrentAccount(): Promise<string|null> {
    const current = await LocalStorage.get("cachedUser");
    return current && current !== "0" ? current : (await LocalStorage.get("login"))?.steamId ?? null;
}
