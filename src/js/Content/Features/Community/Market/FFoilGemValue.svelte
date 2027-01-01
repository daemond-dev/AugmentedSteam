<script lang="ts">
    interface Props {
        gems: number,
        money: Promise<{value: string, gain: string|null}|null>
    }

    const props: Props = $props();

    let newer: Props|null = $state.raw(null); // what came after it was mounted
    const { gems, money } = $derived(newer ?? props);

    export function update(next: Props): void {
        newer = next;
    }

    let node = $state() as HTMLElement;

    export function isConnected(): boolean {
        return node?.isConnected ?? true; // not set until the first render
    }
</script>


<div bind:this={node} title="At the lowest price a Sack of Gems is for sale.">
    Turns into {gems.toLocaleString("en-US")} gems
    {#await money then money}
        {#if money}({money.value}){#if money.gain}<br>{money.gain} more than the lowest listing{/if}{/if}
    {:catch}{/await}
</div>


<style>
    div {
        font-size: var(--text-size-4);
        flex-grow: 1;
        align-content: end;
    }
</style>
