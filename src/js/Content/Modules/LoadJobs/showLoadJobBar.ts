import LoadJobBar from "@Content/Modules/LoadJobs/LoadJobBar.svelte";
import {getOwner} from "@Content/Modules/LoadJobs/LoadJobs.svelte";
import SelectorMap from "@Content/SelectorMap";
import {mount} from "svelte";

const CheckEvery = 2000;

let host: HTMLElement|null = null;

/** Above the page, under Steam's header */
function place(node: HTMLElement): void {
    const content = document.querySelector("#responsive_page_template_content");
    const header = content ? null : document.querySelector(SelectorMap.global.header);
    if (content) {
        content.prepend(node);
    } else if (header) {
        header.after(node);
    } else {
        document.body.prepend(node);
    }
}

/** The load that's going on, on any page that doesn't have the button for it. Takes no room without one. */
export default function showLoadJobBar(): void {
    if (host || !getOwner()) {
        return;
    }
    const node = host = document.createElement("div");
    let isPlaced = false;
    mount(LoadJobBar, {
        target: node,
        props: {
            isWide: document.querySelector(SelectorMap.global.isReact) !== null,
            // Not before. To go back to where a page was scrolled, the browser can count the elements above.
            onshow: () => {
                if (!isPlaced) {
                    isPlaced = true;
                    place(node);
                }
            }
        }
    });
    setInterval(() => {
        if (isPlaced && !node.isConnected) { // Steam's newer pages can draw themselves again
            place(node);
        }
    }, CheckEvery);
}
