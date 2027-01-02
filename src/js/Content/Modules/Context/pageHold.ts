const QuietTime = 60; // what's saved comes in with smaller gaps than this
const MaxTime = 1200; // the same as in hold.css, where it starts a little earlier

/** Shows the page that hold.css keeps out of sight, once it has what was saved. What still has to load doesn't count. */
export default function showPage(): void {
    const root = document.documentElement;
    const show = () => {
        observer.disconnect();
        clearTimeout(quiet);
        clearTimeout(limit);
        root.dataset.asShown = "";
    };
    let quiet = setTimeout(show, QuietTime);
    const limit = setTimeout(show, MaxTime);
    const observer = new MutationObserver(() => {
        clearTimeout(quiet);
        quiet = setTimeout(show, QuietTime);
    });
    observer.observe(document.body, {childList: true, subtree: true, characterData: true});
}
