<script lang="ts">
    import {onMount} from "svelte";

    interface TradeInventoryState {
        isLarge: boolean,
        isLoading: boolean,
        hasFailed: boolean,
        isComplete: boolean,
        isStopped: boolean,
        loaded: number,
        total: number,
        requestsLeft: number,
        requestsAll: number,
        savedAt: number|null,
        isChanged: boolean,
        limitedUntil: number|null
    }

    let inventory: TradeInventoryState|null = $state(null);

    const formatCount = (count: number): string => count.toLocaleString();
    const formatRequests = (count: number): string => `${count} ${count === 1 ? "request" : "requests"}`;

    function formatTime(time: number): string {
        const date = new Date(time);
        const isToday = date.toDateString() === new Date().toDateString();
        return date.toLocaleString([], {...(isToday ? {} : {weekday: "short"}), hour: "numeric", minute: "2-digit"});
    }

    function send(action: "loadAll"|"stop"|"reload"|"getState"): void {
        document.dispatchEvent(new CustomEvent("as_trade_inventory_do", {detail: action}));
    }

    onMount(() => {
        const update = (e: Event) => {
            inventory = JSON.parse((e as CustomEvent<string>).detail);
        };
        document.addEventListener("as_trade_inventory", update);
        send("getState");
        return () => document.removeEventListener("as_trade_inventory", update);
    });
</script>


{#if inventory}
    {@const isLimited = inventory.limitedUntil !== null}
    {#if inventory.hasFailed && !inventory.isLoading}
        <div class="line" role="status">
            <span>
                {#if isLimited}
                    Steam is limiting requests. Try again after {formatTime(inventory.limitedUntil!)}.
                {:else}
                    Couldn't load the items from Steam. Try again.
                {/if}
                {#if inventory.loaded > 0 && !inventory.isComplete}
                    Showing {formatCount(inventory.loaded)} of {formatCount(inventory.total)} items.
                {/if}
            </span>
            <button type="button" class="btn_grey_grey btn_small_thin" disabled={isLimited}
                    onclick={() => send(inventory!.isComplete ? "reload" : "loadAll")}>
                <span>
                    {#if inventory.isComplete}
                        Reload ({formatRequests(inventory.requestsAll)})
                    {:else if inventory.loaded === 0}
                        Load items
                    {:else}
                        Load all items ({formatRequests(inventory.requestsLeft)})
                    {/if}
                </span>
            </button>
        </div>
    {:else if inventory.isLoading && inventory.isLarge}
        <div class="line" role="status">
            <span>Loading {formatCount(inventory.loaded)} of {formatCount(inventory.total)} items…</span>
            {#if inventory.loaded > 0}
                <button type="button" class="btn_grey_grey btn_small_thin" onclick={() => send("stop")}><span>Stop</span></button>
            {/if}
        </div>
    {:else if !inventory.isLoading && !inventory.isComplete}
        <div class="line" role="status">
            <span>Showing {formatCount(inventory.loaded)} of {formatCount(inventory.total)} items.{inventory.isStopped ? "" : " Searching loads the rest."}</span>
            <button type="button" class="btn_grey_grey btn_small_thin" disabled={isLimited} onclick={() => send("loadAll")}>
                <span>Load all items ({formatRequests(inventory.requestsLeft)})</span>
            </button>
        </div>
    {:else if !inventory.isLoading && inventory.savedAt !== null}
        <div class="line" role="status">
            <span>
                Items saved at {formatTime(inventory.savedAt)}.
                {#if inventory.isChanged}This inventory has changed since then.{/if}
            </span>
            <button type="button" class="btn_grey_grey btn_small_thin" disabled={isLimited} onclick={() => send("reload")}>
                <span>Reload ({formatRequests(inventory.requestsAll)})</span>
            </button>
        </div>
    {/if}
{/if}


<style>
    .line {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 6px 12px;
        clear: both;
        padding: 8px 0;
        font-size: 12px;
        color: #acb2b8;
    }
    button {
        border: 0;
        cursor: pointer;
    }
    button:disabled {
        opacity: 0.5;
        cursor: default;
    }
</style>
