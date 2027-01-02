<script lang="ts">
    import {type InventoryItem, ItemType} from "@Background/Modules/Inventory/_types";
    import type {BulkAction, Selection} from "@Content/Features/Community/Inventory/ManageItems/bulk";
    import AccountPicker from "@Content/Features/Community/TradeOffer/AccountPicker.svelte";
    import GemTransfers from "@Content/Modules/Market/GemTransfer";
    import OwnAccounts from "@Content/Modules/Market/OwnAccounts";
    import {onMount} from "svelte";

    interface Props {
        count: number,
        items: InventoryItem[],
        selection: Selection,
        steamId: string, // the account that's signed in
        isWaiting?: boolean, // a press on the review buttons does nothing yet
        onreview: (action: BulkAction) => void,
        onclear: () => void
    }

    let { count, items, selection, steamId, isWaiting = false, onreview, onclear }: Props = $props();

    let accounts: Array<{steamId: string, name: string}> = $state.raw([]);
    let to = $state("");
    let isSending: boolean = $state(false);

    const selected = $derived(items.filter(({hash}) => selection.has(hash)));
    // Only packs can be sent, and only the copies that can be traded
    const packs = $derived(selected.filter(({type}) => type === ItemType.BoosterPack).flatMap(({hash, assets}) => {
        const copies = Math.min(selection.get(hash)!, assets.filter(({isTradable}) => isTradable).length);
        return copies > 0 ? [{hash, count: copies}] : [];
    }));
    const packCount = $derived(packs.reduce((sum, {count}) => sum + count, 0));
    const canSend = $derived(packCount > 0 && accounts.length > 1);

    onMount(async() => {
        const names = await OwnAccounts.getNames(steamId);
        accounts = [...names].map(([id, name]) => ({steamId: id, name}));
    });
</script>


<div class="selection">
    <div class="line">
        <span role="status">{count.toLocaleString("en-US")} {count === 1 ? "item" : "items"} selected</span>
        <button type="button" class="clear" onclick={onclear}>Clear selection</button>
    </div>
    <div class="actions">
        <button type="button" class="btn_darkblue_white_innerfade btn_medium" class:btn_disabled={isWaiting} aria-disabled={isWaiting} onclick={() => onreview("sell")}><span>Review sale</span></button>
        <button type="button" class="btn_darkblue_white_innerfade btn_medium" class:btn_disabled={isWaiting} aria-disabled={isWaiting} onclick={() => onreview("gems")}><span>Review gems</span></button>
        {#if canSend}
            <button type="button" class="btn_darkblue_white_innerfade btn_medium" aria-expanded={isSending} onclick={() => isSending = !isSending}><span>Send {packCount.toLocaleString("en-US")} {packCount === 1 ? "pack" : "packs"} to account</span></button>
        {/if}
    </div>
    {#if canSend && isSending}
        <div class="send">
            <AccountPicker {accounts} bind:to />
            <button type="button" class="btn_blue_steamui btn_medium" disabled={!to}
                    onclick={() => GemTransfers.open({from: steamId, to, kind: "items", amount: packCount, items: packs})}>
                <span>Fill in trade offer ({packCount.toLocaleString("en-US")} {packCount === 1 ? "pack" : "packs"})</span>
            </button>
        </div>
    {/if}
</div>


<style>
    .selection {
        position: sticky;
        bottom: 0;
        z-index: 1;
        display: grid;
        gap: 8px;
        margin-top: 16px;
        padding: 8px 12px 12px;
        border-top: 1px solid #1a9fff;
        background: #1b1d22;
        color: #ffffff;
    }

    .line {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 16px;
    }

    .clear.clear {
        min-height: 32px;
        padding: 0;
        border: 0;
        background: none;
        color: var(--accent, #66c0f4);
        font: inherit;
        cursor: pointer;
    }

    .actions {
        display: flex;
        gap: 8px;
    }

    .send {
        display: grid;
        justify-items: start;
        gap: 12px;
    }

    .send button {
        border: 0;
        cursor: pointer;
    }

    @media (max-width: 700px) {
        .clear.clear {
            min-height: 48px;
        }

        .actions {
            display: grid;
            grid-template-columns: 1fr 1fr;
        }

        .actions button {
            min-height: 44px;
            white-space: nowrap;
        }

        .actions button:nth-child(3) {
            grid-column: 1 / -1;
        }

        .send button {
            min-height: 44px;
        }
    }
</style>
