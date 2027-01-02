import loadBadgeLevels from "@Content/Modules/Community/loadBadgeLevels";
import {getLoadError} from "@Content/Modules/Market/loadError";
import type UserInterface from "@Content/Modules/User/UserInterface";
import {onDestroy} from "svelte";

interface Options {
    user: UserInterface,
    onload: () => Promise<void>, // pages that did load are saved, also when it was stopped or failed
    prepare?: () => Promise<boolean> // before the first request. False when it can't go on.
}

/** Every page of the user's badges, what a list shows of it. Make one while the component starts. */
export default class BadgeLevelsLoad {

    isLoading: boolean = $state(false);
    progress: string|null = $state(null);
    error: string|null = $state(null);

    readonly #options: Options;
    #abort: AbortController|null = null;

    constructor(options: Options) {
        this.#options = options;
        onDestroy(() => this.#abort?.abort());
    }

    async start(): Promise<void> {
        if (this.isLoading) {
            return;
        }
        const {user, onload, prepare} = this.#options;
        const controller = this.#abort = new AbortController();
        this.isLoading = true;
        this.error = null;
        try {
            if (!prepare || await prepare()) {
                await loadBadgeLevels(user, controller.signal, (page, pages) => {
                    this.progress = `Loading badge levels, page ${page} of ${pages}`;
                });
            }
        } catch (e) {
            if (!controller.signal.aborted) {
                console.error(e);
                this.error = getLoadError(e, "Couldn't load all badge levels. Wait a minute, then try again.");
            }
        }
        try {
            await onload();
        } finally {
            this.progress = null;
            this.isLoading = false;
        }
    }

    stop(): void {
        this.#abort?.abort();
        this.progress = "Stopping";
    }
}
