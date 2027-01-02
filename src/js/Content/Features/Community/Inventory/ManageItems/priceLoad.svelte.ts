import type {InventoryItem} from "@Background/Modules/Inventory/_types";
import JobFollower from "@Content/Modules/LoadJobs/JobFollower.svelte";
import getPriceTasks from "@Content/Modules/LoadJobs/priceTasks";
import type {LoadTask} from "@Content/Modules/LoadJobs/types";

interface Options {
    onload: () => Promise<void>, // reads everything that's saved again, the cards of the same games were loaded too
    prepare?: (signal: AbortSignal, follower: JobFollower) => Promise<boolean>, // before the first request. False when it can't go on.
    getFailure?: (e: unknown) => string|null // for what only the page around this knows, null for the usual one
}

/** The lowest listings of the user's items, the same load in every tab that needs them. Make one while the component starts. */
export default class PriceLoad {

    readonly follower: JobFollower;
    readonly #prepare: Options["prepare"];

    constructor({onload, prepare, getFailure}: Options) {
        this.#prepare = prepare;
        this.follower = new JobFollower({
            sources: ["itemPrices"],
            onchange: onload,
            getFailure: e => getFailure?.(e) ?? "Couldn't load all prices. Wait a minute, then try again."
        });
    }

    get message(): string|null {
        return this.follower.limit ?? this.follower.error;
    }

    /** @param needsSack The gem price too */
    start(getItems: () => InventoryItem[], setSizes: Map<number, number>, needsSack: boolean = false): Promise<void> {
        const prepare = this.#prepare;
        return this.follower.start({source: "itemPrices", what: "prices"}, () => {
            const tasks: LoadTask[] = getPriceTasks(getItems(), setSizes);
            return needsSack && !tasks.some(({type}) => type === "ownSack") ? [...tasks, {type: "ownSack"}] : tasks;
        }, prepare && (signal => prepare(signal, this.follower)));
    }
}
