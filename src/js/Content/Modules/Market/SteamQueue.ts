import {HTTPError} from "@Core/Errors/Errors";
import LocalStorage from "@Core/Storage/LocalStorage";

const LockName = "as_steam_queue";
const DefaultDelay = 1000;

/** Between requests when many are sent in a row. Steam blocks more than about 50 a minute, for a while and for every feature. */
export const BulkDelay = 2000;
const Cooldown = 15 * 60 * 1000;

export class RateLimitError extends Error {
    constructor(until: number) {
        const time = new Date(until).toLocaleTimeString([], {hour: "numeric", minute: "2-digit"});
        super(`Steam is limiting requests. Try again after ${time}.`);
        this.name = "RateLimitError";
    }
}

/** It was somebody else's turn. Only for a request with canSend, others wait. */
export class NotYetError extends Error {
    constructor() {
        super("Another request goes first");
        this.name = "NotYetError";
    }
}

/** canSend said no */
export class StoppedError extends Error {
    constructor() {
        super("The request isn't needed anymore");
        this.name = "StoppedError";
    }
}

export interface QueueOptions {
    delay?: number,
    signal?: AbortSignal, // cancels the request while it's waiting for its turn
    // Asked right before sending. With it the request never waits for its turn, so that a long load can't hold up what the user clicks.
    canSend?: () => Promise<boolean>
}

/**
 * Steam blocks further requests for a while after too many of them.
 * Requests in this queue are sent one at a time across all open tabs, and not at all while Steam is limiting them.
 */
export default class SteamQueue {

    /** When the pause after too many requests ends, null when there is none. Sends nothing. */
    static async getLimitedUntil(): Promise<number|null> {
        const until = await LocalStorage.get("steam_cooldown") ?? 0;
        return until > Date.now() ? until : null;
    }

    /** Milliseconds until the next request can be sent. Throws RateLimitError while there can't be one. */
    static async getWait(delay: number): Promise<number> {
        const limitedUntil = await this.getLimitedUntil();
        if (limitedUntil !== null) {
            throw new RateLimitError(limitedUntil);
        }
        const elapsed = Date.now() - (await LocalStorage.get("steam_last_request") ?? 0);
        return elapsed >= delay || elapsed < 0 ? 0 : delay - elapsed; // negative when the clock was changed
    }

    /**
     * The background worker has a lock of its own, so it and the pages only know about each other from what's saved.
     * That's read again after each wait, either one could have been limited in the meantime.
     */
    private static async waitForTurn(delay: number, signal?: AbortSignal): Promise<void> {
        for (;;) {
            const wait = await this.getWait(delay);
            if (wait === 0) {
                return;
            }
            await new Promise<void>(resolve => {
                const done = () => {
                    clearTimeout(timer);
                    signal?.removeEventListener("abort", done);
                    resolve();
                };
                const timer = setTimeout(done, wait);
                signal?.addEventListener("abort", done); // nobody should wait for a request that isn't sent anymore
            });
            signal?.throwIfAborted();
        }
    }

    /**
     * @param getSaved Checked once it's this request's turn, another tab could have loaded the same data by then
     */
    static run<T>(
        request: () => Promise<T>,
        {delay = DefaultDelay, getSaved, signal, canSend}: QueueOptions & {getSaved?: () => Promise<T|null>} = {}
    ): Promise<T> {
        if (canSend) {
            return this.runIfFree(request, delay, canSend, getSaved);
        }
        return navigator.locks.request(LockName, {signal}, async () => {
            const savedData = await getSaved?.();
            if (savedData) {
                return savedData;
            }

            await this.waitForTurn(delay, signal);
            signal?.throwIfAborted();
            return this.send(request);
        }) as Promise<T>;
    }

    private static runIfFree<T>(
        request: () => Promise<T>, delay: number, canSend: () => Promise<boolean>, getSaved?: () => Promise<T|null>
    ): Promise<T> {
        return navigator.locks.request(LockName, {ifAvailable: true}, async lock => {
            const savedData = lock && await getSaved?.();
            if (savedData) {
                return savedData;
            }
            if (!lock || await this.getWait(delay) > 0) {
                throw new NotYetError();
            }
            if (!await canSend()) {
                throw new StoppedError();
            }
            return this.send(request);
        }) as Promise<T>;
    }

    /** Only while holding the lock */
    private static async send<T>(request: () => Promise<T>): Promise<T> {
        // The page could be closed before the request is done
        await LocalStorage.set("steam_last_request", Date.now());

        try {
            return await request();
        } catch (e) {
            if (e instanceof HTTPError && e.code === 429) {
                const until = Date.now() + Cooldown;
                await LocalStorage.set("steam_cooldown", until);
                throw new RateLimitError(until);
            }
            throw e;
        } finally {
            await LocalStorage.set("steam_last_request", Date.now());
        }
    }
}
