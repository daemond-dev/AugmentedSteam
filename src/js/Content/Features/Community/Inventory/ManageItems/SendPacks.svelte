<script lang="ts">
    import {countCopies} from "@Content/Features/Community/Inventory/ManageItems/itemList";
    import type {OwnedPack} from "@Content/Features/Community/Inventory/ManageItems/packValues";
    import AccountPicker from "@Content/Features/Community/TradeOffer/AccountPicker.svelte";
    import GemTransfers from "@Content/Modules/Market/GemTransfer";
    import OwnAccounts from "@Content/Modules/Market/OwnAccounts";
    import {onMount} from "svelte";
    import {SvelteMap} from "svelte/reactivity";

    interface Props {
        packs: OwnedPack[],
        steamId: string // the account that's signed in
    }

    let { packs, steamId }: Props = $props();

    let accounts: Array<{steamId: string, name: string}> = $state.raw([]);
    let to = $state("");
    const picked: SvelteMap<string, number> = new SvelteMap(); // copies by market hash

    const sendable = $derived(packs
        .map(({item}) => ({hash: item.hash, name: item.name, copies: countCopies(item, {tradableOnly: true})}))
        .filter(({copies}) => copies > 0));
    // Packs can be gone by the time they're sent
    const chosen = $derived(sendable.flatMap(({hash, copies}) => {
        const count = Math.min(picked.get(hash) ?? 0, copies);
        return count > 0 ? [{hash, count}] : [];
    }));
    const total = $derived(chosen.reduce((sum, {count}) => sum + count, 0));
    const isAll = $derived(chosen.length === sendable.length);

    function toggle(hash: string, copies: number): void {
        if (picked.has(hash)) {
            picked.delete(hash);
        } else {
            picked.set(hash, copies);
        }
    }

    function toggleAll(): void {
        const wasAll = isAll;
        for (const {hash, copies} of sendable) {
            if (wasAll) {
                picked.delete(hash);
            } else if (!picked.has(hash)) {
                picked.set(hash, copies);
            }
        }
    }

    function setCopies(input: HTMLInputElement, hash: string, copies: number): void {
        const count = Math.min(copies, Math.max(1, Math.floor(input.valueAsNumber) || 1));
        input.value = String(count);
        picked.set(hash, count);
    }

    onMount(async() => {
        const names = await OwnAccounts.getNames(steamId);
        accounts = [...names].map(([id, name]) => ({steamId: id, name}));
    });
</script>


{#if accounts.length > 1 && sendable.length > 0}
    <details>
        <summary>Send packs to another account</summary>
        <div class="form">
            <AccountPicker {accounts} bind:to />
            <button type="button" class="btn_grey_grey btn_medium" onclick={toggleAll}><span>{isAll ? "Clear selection" : "Select all"}</span></button>
            <ul>
                {#each sendable as {hash, name, copies} (hash)}
                    <li>
                        <label>
                            <input type="checkbox" checked={picked.has(hash)} onchange={() => toggle(hash, copies)}>
                            <span>{name}</span>
                        </label>
                        {#if copies > 1}
                            {#if picked.has(hash)}
                                <input type="number" inputmode="numeric" min="1" max={copies} value={picked.get(hash)}
                                       aria-label="Copies of {name}" onchange={e => setCopies(e.currentTarget, hash, copies)}>
                            {/if}
                            <span class="copies">{picked.has(hash) ? "of " : ""}{copies.toLocaleString("en-US")}</span>
                        {/if}
                    </li>
                {/each}
            </ul>
            <button type="button" class="btn_blue_steamui btn_medium" disabled={total === 0 || !to}
                    onclick={() => GemTransfers.open({from: steamId, to, kind: "items", amount: total, items: chosen})}>
                <span>Fill in trade offer{total > 0 ? ` (${total.toLocaleString("en-US")} ${total === 1 ? "pack" : "packs"})` : ""}</span>
            </button>
        </div>
    </details>
{/if}


<style>
    details {
        margin: 12px 0;
    }

    summary {
        width: fit-content;
        padding: 6px 0;
        cursor: pointer;
    }

    .form {
        display: grid;
        justify-items: start;
        gap: 12px;
        padding: 8px 0;
    }

    ul {
        width: 100%;
        max-height: 420px;
        margin: 0;
        padding: 0;
        overflow-y: auto;
        list-style: none;
    }

    li {
        display: flex;
        align-items: center;
        gap: 8px;
        min-height: 36px;
        border-top: 1px solid var(--line, #32363f);
    }

    label {
        display: flex;
        flex: 1;
        align-items: center;
        gap: 10px;
        min-width: 0;
        padding: 8px 0;
        overflow-wrap: anywhere;
        cursor: pointer;
    }

    input[type="checkbox"] {
        flex: none;
    }

    input[type="number"] {
        width: 64px;
        padding: 6px 8px;
        border: 1px solid var(--line, #000000);
        border-radius: 3px;
        background: var(--surface, #1b1d22);
        color: var(--text, #dfe3e6);
        font: inherit;
    }

    .copies {
        color: var(--quiet, #acb2b8);
        white-space: nowrap;
    }

    button {
        border: 0;
        cursor: pointer;
    }

    button:disabled {
        opacity: 0.5;
        cursor: default;
    }

    @media (max-width: 700px) {
        li, button, input[type="number"] {
            min-height: 44px;
        }
    }
</style>
