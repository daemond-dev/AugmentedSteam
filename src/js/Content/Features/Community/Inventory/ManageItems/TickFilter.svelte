<script lang="ts">
    import {onMount, type Snippet} from "svelte";

    interface Props {
        label: string,
        summary: string, // what it shows while it's closed
        children: Snippet // a label with a checkbox for each choice
    }

    let {label, summary, children}: Props = $props();

    const id = $props.id();
    let list = $state() as HTMLDetailsElement;

    onMount(() => {
        // The panel around it keeps key presses to itself and closes on Escape, unless it's used here
        list.addEventListener("keydown", e => {
            if (e.key === "Escape" && list.open) {
                e.preventDefault();
                list.open = false;
                list.querySelector("summary")?.focus();
            }
        });

        const closeOutside = (e: Event) => {
            if (list.open && !e.composedPath().includes(list)) {
                list.open = false;
            }
        };
        document.addEventListener("pointerdown", closeOutside, true);
        document.addEventListener("focusin", closeOutside, true);
        return () => {
            document.removeEventListener("pointerdown", closeOutside, true);
            document.removeEventListener("focusin", closeOutside, true);
        };
    });
</script>


<div class="type">
    <span id="{id}-label">{label}</span>
    <details class="types" bind:this={list}>
        <summary id="{id}-value" aria-labelledby="{id}-label {id}-value">{summary}</summary>
        <div class="list" role="group" aria-labelledby="{id}-label">
            {@render children()}
        </div>
    </details>
</div>


<style>
    .type {
        display: flex;
        align-items: center;
        gap: 6px;
    }

    .types {
        position: relative;
    }

    summary {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        box-sizing: border-box;
        min-width: 130px;
        padding: 6px 8px;
        border: 1px solid #000000;
        border-radius: 3px;
        background: #1b1d22;
        color: #dfe3e6;
        cursor: pointer;
        list-style: none;

        &::after {
            flex: none;
            width: 6px;
            height: 6px;
            margin: -4px 2px 0;
            border: solid currentColor;
            border-width: 0 1px 1px 0;
            transform: rotate(45deg);
            content: "";
        }
    }

    .list {
        position: absolute;
        top: calc(100% + 4px);
        left: 0;
        z-index: 10;
        box-sizing: border-box;
        width: max-content;
        min-width: 100%;
        max-height: min(60vh, 480px);
        padding: 4px 0;
        overflow-y: auto;
        overscroll-behavior: contain;
        border: 1px solid #000000;
        border-radius: 3px;
        background: #1b1d22;
        color: #dfe3e6;
        box-shadow: 0 4px 16px rgb(0 0 0 / 50%);
    }

    .list :global(label) {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 6px 12px;
        cursor: pointer;

        &:hover {
            background: rgb(255 255 255 / 10%);
        }
    }
</style>
