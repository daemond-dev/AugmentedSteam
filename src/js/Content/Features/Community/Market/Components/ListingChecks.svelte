<script lang="ts">
    import CheckButton from "@Content/Features/Community/Market/Components/CheckButton.svelte";
    import type {ListingsSummary} from "@Content/Features/Community/Market/FListingCheck";
    import {formatChecked} from "@Content/Modules/Market/age";
    import {holdPage} from "@Content/Modules/Context/pageHold";
    import {onMount} from "svelte";

    interface Props {
        refresh: () => Promise<ListingsSummary>
    }

    let { refresh }: Props = $props();

    const AgeInterval = 60 * 1000;

    let node = $state() as HTMLElement|undefined;
    let summary: ListingsSummary|null = $state.raw(null);
    let running: Promise<void>|null = null;
    let isOutdated = false;

    const text = $derived.by(() => {
        if (!summary) {
            return "";
        }
        const {count, hasOtherPages, outpriced, unchecked, unclear, checkedAt} = summary;
        const now = Date.now(); // the summary is made again every minute
        const listings = `${count.toLocaleString("en-US")} ${count === 1 ? "listing" : "listings"}${hasOtherPages ? " on this page" : ""}`;
        if (unchecked === count) {
            return `${listings}, none checked yet.`;
        }
        return `${outpriced === 0 ? "None" : outpriced.toLocaleString("en-US")} of ${listings} outpriced`
            + `${unclear > 0 ? `, ${unclear.toLocaleString("en-US")} unclear` : ""}`
            + `${unchecked > 0 ? `, ${unchecked.toLocaleString("en-US")} not checked` : ""}.`
            + (checkedAt ? ` ${formatChecked([checkedAt.oldest, checkedAt.newest], now)}` : "");
    });

    export function isConnected(): boolean {
        return node?.isConnected ?? true; // not set until the first render, or without listings
    }

    /** One at a time. What changes during one is in the next, however many times it was asked for. */
    export function update(): Promise<void> {
        isOutdated = true;
        running ??= (async () => {
            try {
                while (isOutdated) {
                    isOutdated = false;
                    summary = await refresh();
                }
            } catch (e) {
                console.error(e);
            } finally {
                running = null;
            }
        })();
        return running;
    }

    onMount(() => {
        const onvisible = () => {
            if (document.visibilityState === "visible") {
                update(); // other tabs save prices too
            }
        };
        holdPage(update());
        const timer = setInterval(onvisible, AgeInterval);
        document.addEventListener("visibilitychange", onvisible);
        return () => {
            clearInterval(timer);
            document.removeEventListener("visibilitychange", onvisible);
        };
    });
</script>


<section bind:this={node} aria-labelledby="as-listing-check" class="as-listing-check" hidden={!summary?.count}>
    <h2 id="as-listing-check">Listing check</h2>
    <p>{text}{#if summary?.hasUnseen}{" "}Cheaper ones can be your own, on pages you haven't opened.{/if}</p>
    <CheckButton what="prices" items={summary?.outdated ?? []} onupdate={update}/>
</section>


<style>
    section {
        margin: 12px 0;
        padding: 12px 16px;
        border-radius: 4px;
        background: rgba(0, 0, 0, 0.3);
        color: #c6d4df;
        font-size: 14px;
        line-height: 1.4;
    }

    section[hidden] {
        display: none;
    }

    h2 {
        margin: 0 0 6px;
        color: #fff;
        font-size: 16px;
        font-weight: 500;
    }

    p {
        margin: 0;
    }
</style>
