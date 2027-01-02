import type {LoadTask} from "@Content/Modules/LoadJobs/types";

/** What the features of the list still have to load, so that one button can do all of it */
export class BadgeLoads {
    markets: {text: string, requests: number, isAtLeast: boolean, tasks: LoadTask[]}|null = $state.raw(null);
}
