/** When the oldest of some numbers was loaded, for the age of what's worked out from them. Null when they were all just loaded. */
export default function getOldest(times: Iterable<number|null|undefined>): number|null {
    const known = Array.from(times).filter(time => typeof time === "number");
    return known.length > 0 ? Math.min(...known) : null;
}
