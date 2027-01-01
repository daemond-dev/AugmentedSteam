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
    // Not a div: to go back to where a page was scrolled, browsers count the divs before it
    const node = host = document.createElement("aside");
    mount(LoadJobBar, {target: node, props: {isWide: document.querySelector(SelectorMap.global.isReact) !== null}});
    place(node);
    setInterval(() => {
        if (!node.isConnected) { // Steam's newer pages can draw themselves again
            place(node);
        }
    }, CheckEvery);
}
