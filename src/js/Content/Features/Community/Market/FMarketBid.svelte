<script lang="ts">
    import type {BidChoice} from "@Content/Modules/Market/bidPrice";

    interface Props {
        onbid: (type: BidChoice) => Promise<void>
    }

    let { onbid }: Props = $props();

    let smart: {price: string, perCard: string, note: string}|null = $state.raw(null);

    /** Null when no bid is known, pressing the button loads it then */
    export function update(value: typeof smart): void {
        smart = value;
    }

    let node = $state() as HTMLElement;
    let loading: boolean = $state(false);
    let error: string|null = $state(null);

    export function isConnected(): boolean {
        return node?.isConnected ?? true; // not set until the first render
    }

    async function handleClick(type: BidChoice): Promise<void> {
        loading = true;
        error = null;
        try {
            await onbid(type);
        } catch (e) {
            console.error(e);
            error = e instanceof Error ? e.message : String(e);
        }
        loading = false;
    }
</script>


<div class="bids" bind:this={node}>
    <button type="button" class="main" onclick={() => handleClick("smart")} disabled={loading}>Smart bid{smart ? ` (${smart.price})` : ""}</button>
    {#if smart?.perCard || smart?.note}
        <p>{[smart.perCard && `${smart.perCard}.`, smart.note].filter(Boolean).join(" ")}</p>
    {/if}
    <div class="others">
        <button type="button" onclick={() => handleClick("lowest")} disabled={loading}>Bid Lowest</button>
        <button type="button" onclick={() => handleClick("above")} disabled={loading}>Bid Lowest+</button>
    </div>
    {#if error}
        <p class="error" role="alert">{error}</p>
    {/if}
</div>


<style>
    .bids {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: var(--spacing-2);
    }

    button {
        height: 48px;
        padding: 0 var(--spacing-3);
        border: 0;
        border-radius: var(--control-radius);
        font-family: inherit;
        font-size: 18px;
        white-space: nowrap;
        color: #fff;
        background: var(--color-dull-8);
        cursor: pointer;
        transition: background 200ms ease;

        &:hover {
            background: var(--color-dull-10);
        }

        &:disabled {
            cursor: wait;
            opacity: 0.6;
        }
    }

    /* Blue like on badge pages */
    .main {
        min-width: 150px;
        background: #2870bd;

        &:hover {
            background: #3585d6;
        }
    }

    .others {
        display: flex;
        gap: var(--spacing-2);

        & button {
            padding: 0 var(--spacing-2);
            font-size: 14px;
        }
    }

    p {
        margin: 0;
        color: var(--color-dull-11, #acb2b8);
        max-width: 260px;
        text-align: center;
        font-size: var(--text-size-2);
    }

    .error {
        color: #fff;
    }
</style>
