const QuietTime = 60; // the last changes of what's done come in with smaller gaps than this
const MaxTime = 2500; // the same as in hold.css, where it starts a little earlier

const held: Set<Promise<unknown>> = new Set();

/** For what comes from saved data. The page isn't shown before that's in. What asks Steam for something never holds it. */
export function holdPage(loading: Promise<unknown>): void {
    const settled = loading.catch(() => {}).finally(() => held.delete(settled));
    held.add(settled);
}

/** Shows the page that hold.css keeps out of sight, once everything that holds it is done */
export default function showPage(): void {
    const root = document.documentElement;
    let quiet: ReturnType<typeof setTimeout>|undefined;
    const show = () => {
        observer.disconnect();
        clearTimeout(quiet);
        clearTimeout(limit);
        root.dataset.asShown = "";
    };
    const wait = () => {
        clearTimeout(quiet);
        quiet = setTimeout(() => {
            if (held.size > 0) {
                Promise.all(held).then(wait);
            } else {
                show();
            }
        }, QuietTime);
    };
    const limit = setTimeout(show, MaxTime);
    const observer = new MutationObserver(wait);
    observer.observe(document.body, {childList: true, subtree: true, characterData: true});
    wait();
}
