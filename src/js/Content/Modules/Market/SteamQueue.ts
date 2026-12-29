import {HTTPError} from "@Core/Errors/Errors";
import LocalStorage from "@Core/Storage/LocalStorage";

const LockName = "as_steam_queue";
const DefaultDelay = 1000;
const Cooldown = 15 * 60 * 1000;

export class RateLimitError extends Error {
    constructor(until: number) {
        const time = new Date(until).toLocaleTimeString([], {hour: "numeric", minute: "2-digit"});
        super(`Steam is limiting requests. Try again after ${time}.`);
        this.name = "RateLimitError";
    }
}

/**
 * Steam blocks further requests for a while after too many of them.
 * Requests in this queue are sent one at a time across all open tabs, and not at all while Steam is limiting them.
 */
export default class SteamQueue {

    /**
     * @param getSaved Checked once it's this request's turn, another tab could have loaded the same data by then
     */
    static run<T>(
        request: () => Promise<T>,
        {delay = DefaultDelay, getSaved}: {delay?: number, getSaved?: () => Promise<T|null>} = {}
    ): Promise<T> {
        return navigator.locks.request(LockName, async () => {
            const savedData = await getSaved?.();
            if (savedData) {
                return savedData;
            }

            const {lastRequest, cooldownUntil} = await LocalStorage.get("steam_queue")
                ?? {lastRequest: 0, cooldownUntil: 0};

            if (cooldownUntil > Date.now()) {
                throw new RateLimitError(cooldownUntil);
            }

            // Never wait longer than the delay, the clock could have been changed
            const wait = Math.min(lastRequest + delay - Date.now(), delay);
            if (wait > 0) {
                await new Promise(resolve => setTimeout(resolve, wait));
            }

            // The page could be closed before the request is done
            await LocalStorage.set("steam_queue", {lastRequest: Date.now(), cooldownUntil: 0});

            try {
                return await request();
            } catch (e) {
                if (e instanceof HTTPError && e.code === 429) {
                    const until = Date.now() + Cooldown;
                    await LocalStorage.set("steam_queue", {lastRequest: Date.now(), cooldownUntil: until});
                    throw new RateLimitError(until);
                }
                throw e;
            } finally {
                const saved = await LocalStorage.get("steam_queue");
                await LocalStorage.set("steam_queue", {
                    lastRequest: Date.now(),
                    cooldownUntil: saved?.cooldownUntil ?? 0
                });
            }
        }) as Promise<T>;
    }
}
