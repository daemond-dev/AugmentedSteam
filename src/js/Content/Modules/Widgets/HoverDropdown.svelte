<script lang="ts">
    import type {Snippet} from "svelte";

    interface Props {
        activeText: string,
        label?: string, // what the choice is for, when nothing next to the button says so
        children: Snippet<[void]>
    }

    let { activeText, label, children }: Props = $props();

    let root: HTMLElement|undefined = $state();
    let isOpen: boolean = $state(false);

    /** A mouse opens the list by pointing at it, so its click changes nothing. Keys have a detail of 0. */
    function toggle(e: MouseEvent): void {
        if (e.detail === 0 || !window.matchMedia("(hover: hover)").matches) {
            isOpen = !isOpen;
        }
    }

    /** A tick leaves the list open for the next one */
    function closeAfterPick(e: MouseEvent): void {
        if (e.target instanceof Element && e.target.closest("button, a")) {
            isOpen = false;
        }
    }

    function closeOutside(e: Event): void {
        if (isOpen && e.target instanceof Node && !root?.contains(e.target)) {
            isOpen = false;
        }
    }
</script>

<svelte:window onclick={closeOutside} onkeydown={e => {
    if (e.key === "Escape") {
        isOpen = false;
    }
}} />


<div class="as-dropdown" class:open={isOpen} bind:this={root}>
    <button type="button" class="as-active" aria-expanded={isOpen} aria-label={label && `${label} ${activeText}`} onclick={toggle}>
        <span>{activeText}</span>
        <i></i>
    </button>

    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
    <ul onclick={closeAfterPick}>
        {@render children()}
    </ul>
</div>

<style>
    .as-dropdown {
        position: relative;

        &.open ul, &:has(:focus-visible) ul {
            opacity: 1;
            pointer-events: auto;
        }
    }

    /* On a touchscreen this would stay after the tap that closes the list */
    @media (hover: hover) {
        .as-dropdown:hover ul {
            opacity: 1;
            pointer-events: auto;
        }
    }

    .as-active {
        cursor: pointer;
        background: hsla(from var(--as-accent) h s l / 0.4);
        border: 0;
        font-family: inherit;
        font-size: 12px;
        color: var(--as-accent);
        line-height: 29px;
        padding: 0 7px;
        display: block;
        width: 100%;
        text-align: left;
        white-space: nowrap;

        &:hover {
            color: #ffffff;
            background: linear-gradient(-60deg, var(--as-accent), #417a9b);
        }

        & i {
            width: 19px;
            height: 12px;
            padding: 0;
            display: inline-block;
            background-image: url(https://store.cloudflare.steamstatic.com/public/images/v6/btn_arrow_down_padded.png);
            background-position: center;
            background-repeat: no-repeat;
            cursor: pointer;
            vertical-align: text-bottom;
        }

        &:hover i {
            background-image: url(https://store.cloudflare.steamstatic.com/public/images/v6/btn_arrow_down_padded_white.png);
        }
    }

    ul {
        opacity: 0;
        list-style-type: none;
        margin: 0;
        padding: 6px 0;
        background: #417a9b;
        box-shadow: 0 0 12px #000000;
        position: absolute;
        right: 0;
        z-index: 200;
        pointer-events: none;
        transition: opacity 200ms;
    }

    /* As wide as the screen when it has to be, wherever its button is */
    @media (max-width: 600px) {
        .as-dropdown {
            position: static;
        }

        ul {
            right: 8px;
            left: 8px;
            box-sizing: border-box;
            width: fit-content;
            margin-left: auto;
        }
    }

    /* A line that says something about the choices below it */
    ul :global(li.as-note) {
        margin: 6px 20px 2px;
        font-size: 12px;
        color: #c6d4df;
        pointer-events: none;
    }

    ul :global(li:not(.as-note)) {
        color: #e5e4dc;
        margin: 0 8px;

        &:hover {
            color: #171d25;
            background: #dcdedf;
        }

        & :global(a), & :global(button) {
            border: 0;
            outline: 0;
            text-decoration: none;
            font-size: 12px;
            line-height: normal;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
            padding: 5px 12px;
            display: block;
            width: 100%;
            box-sizing: border-box;
            text-align: left;
            color: inherit;
            background: inherit;
            cursor: pointer;
        }
    }
</style>