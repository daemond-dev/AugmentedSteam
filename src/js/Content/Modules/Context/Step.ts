import TimeUtils from "@Core/Utils/TimeUtils";

const MaxTime = 2000; // it can be waiting for Steam, or its feature can be off

/** Something the other features of a page wait for, so they don't do their work twice */
export default class Step {

    readonly done: Promise<unknown>;
    #finish!: () => void;

    constructor() {
        this.done = Promise.race([new Promise<void>(resolve => this.#finish = resolve), TimeUtils.timer(MaxTime)]);
    }

    finish(): void {
        this.#finish();
    }
}
