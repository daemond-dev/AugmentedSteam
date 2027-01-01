<script lang="ts">
    import {sortByNeed, type CheckItem} from "@Content/Features/Community/Market/checkItems";
    import JobFollower from "@Content/Modules/LoadJobs/JobFollower.svelte";
    import {getBookKey} from "@Content/Modules/Market/bookItem";
    import {BulkDelay} from "@Content/Modules/Market/SteamQueue";
    import {untrack} from "svelte";

    interface Props {
        what: "bids"|"prices",
        items: CheckItem[], // the ones without a current answer, can have the same item several times
        onupdate: () => Promise<void> // during a check and after it
    }

    let { what, items, onupdate }: Props = $props();

    const source = $derived(what === "bids" ? "orders" : "listings");
    const follower = new JobFollower({
        sources: untrack(() => [source]),
        onchange: () => onupdate(),
        getFailure: () => `Couldn't check all ${what}. Wait a minute, then try again.`
    });
    const error = $derived(follower.error ?? follower.limit);

    const wanted = $derived.by(() => Array.from(new Map(sortByNeed(items).map(item => [getBookKey(item), item])).values())
        .filter(item => !follower.useless.has(getBookKey(item))));
    const text = $derived.by(() => {
        const count = wanted.length;
        const minutes = Math.round(count * BulkDelay / 60_000);
        return `Check ${what} (${count} ${count === 1 ? "request" : "requests"}${minutes < 2 ? "" : `, about ${minutes} minutes`})`;
    });

    function check(): void {
        follower.start({source, what, verb: "check"}, () => wanted.map(({appid, marketHash, currency, newerThan}) => ({type: "bid", appid, hash: marketHash, currency, newerThan})));
    }
</script>


{#if follower.isLoading}
    <p {@attach follower.control}>
        <span role="status">{follower.progress}</span>
        <button type="button" onclick={() => follower.stop()}>Stop</button>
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
