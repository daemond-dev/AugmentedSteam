<script lang="ts">
    import {sortByNeed, type CheckItem} from "@Content/Features/Community/Market/checkItems";
    import loadBooks, {getBookKey} from "@Content/Modules/Market/loadBooks";
    import {getLoadError} from "@Content/Modules/Market/loadError";
    import {BulkDelay, RateLimitError} from "@Content/Modules/Market/SteamQueue";
    import {onMount} from "svelte";

    interface Props {
        what: "bids"|"prices",
        items: CheckItem[], // the ones without a current answer, can have the same item several times
        onupdate: () => Promise<void> // after each request
    }

    let { what, items, onupdate }: Props = $props();

    let progress: string|null = $state(null);
    let error: string|null = $state(null);
    let useless: Set<string> = $state.raw(new Set());
    let abort: AbortController|null = null;

    const wanted = $derived.by(() => Array.from(new Map(sortByNeed(items).map(item => [getBookKey(item), item])).values())
        .filter(item => !useless.has(getBookKey(item))));
    const text = $derived.by(() => {
        const count = wanted.length;
        const minutes = Math.round(count * BulkDelay / 60_000);
        return `Check ${what} (${count} ${count === 1 ? "request" : "requests"}${minutes < 2 ? "" : `, about ${minutes} minutes`})`;
    });

    async function check(): Promise<void> {
        const controller = new AbortController();
        const {signal} = controller;
        const list = wanted;
        abort = controller;
        error = null;
        try {
            await loadBooks(list, signal, request => {
                progress = `Checking ${what}, request ${request} of ${list.length}`;
            }, async keys => {
                useless = new Set([...useless, ...keys]);
                await onupdate();
            });
        } catch (e) {
            if (e instanceof RateLimitError || !signal.aborted) {
                console.error(e);
                error = getLoadError(e, `Couldn't check all ${what}. Wait a minute, then try again.`);
            }
        }
        progress = null;
        abort = null;
    }

    function stop(): void {
        abort?.abort();
        progress = "Stopping";
    }

    onMount(() => () => abort?.abort());
</script>


{#if progress}
    <p>
        <span role="status">{progress}</span>
        <button type="button" onclick={stop}>Stop</button>
    </p>
{:else if wanted.length > 0}
    <p><button type="button" onclick={check}>{text}</button></p>
{/if}
{#if error}
    <p class="bad" role="alert">{error}</p>
{/if}


<style>
    p {
        margin: 8px 0 0;
    }

    .bad {
        color: #ffb38a;
    }

    button {
        padding: 4px 10px;
        border: 0;
        border-radius: 2px;
        background: #3d4450;
        color: #fff;
        font: inherit;
        cursor: pointer;

        &:hover {
            background: #4b5463;
        }
    }
</style>
