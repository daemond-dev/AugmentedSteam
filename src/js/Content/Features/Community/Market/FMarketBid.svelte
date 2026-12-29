<script lang="ts">
    interface Props {
        onbid: () => Promise<void>
    }

    let { onbid }: Props = $props();

    let node = $state() as HTMLElement;
    let loading: boolean = $state(false);
    let error: string|null = $state(null);

    export function isConnected(): boolean {
        return node?.isConnected ?? true; // not set until the first render
    }

    async function handleClick(): Promise<void> {
        loading = true;
        error = null;
        try {
            await onbid();
        } catch (e) {
            console.error(e);
            error = e instanceof Error ? e.message : String(e);
        }
        loading = false;
    }
</script>


<div bind:this={node}>
    <button type="button" onclick={handleClick} disabled={loading}>Bid Lowest</button>
    {#if error}
        <p role="alert">{error}</p>
    {/if}
</div>


<style>
    div {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: var(--spacing-2);
    }

    button {
        min-width: 150px;
        height: 48px;
        padding: 0 var(--spacing-3);
        border: 0;
        border-radius: var(--control-radius);
        font-family: inherit;
        font-size: 18px;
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

    p {
        margin: 0;
        max-width: 260px;
        text-align: center;
        font-size: var(--text-size-2);
    }
</style>
