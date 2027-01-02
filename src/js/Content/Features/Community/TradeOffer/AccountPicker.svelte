<script lang="ts">
    import {getAccountLabel} from "@Content/Modules/Market/CraftablePacks";
    import GemTransfers from "@Content/Modules/Market/GemTransfer";
    import LocalStorage from "@Core/Storage/LocalStorage";
    import {onMount} from "svelte";

    interface Props {
        accounts: Array<{steamId: string, name: string}>, // the one that's signed in comes first
        to: string // Steam ID of the one that gets the items, the main account until another one is picked
    }

    let { accounts, to = $bindable() }: Props = $props();

    let main = $state("");
    let hasLink = $state(true);

    const others = $derived(accounts.slice(1));
    const receiver = $derived(others.find(({steamId}) => steamId === to) ?? others[0]!);

    async function pick(steamId: string): Promise<void> {
        to = steamId;
        const isKnown = await GemTransfers.canReceive(steamId);
        if (to === steamId) {
            hasLink = isKnown;
        }
    }

    async function toggleMain(isMain: boolean): Promise<void> {
        main = isMain ? receiver.steamId : "";
        await (isMain ? LocalStorage.set("main_account", main) : LocalStorage.remove("main_account"));
    }

    onMount(async() => {
        main = await LocalStorage.get("main_account") ?? "";
        await pick(others.some(({steamId}) => steamId === main) ? main : others[0]!.steamId);
    });
</script>


<div class="accounts">
    <label>
        To
        <select value={receiver.steamId} onchange={e => pick(e.currentTarget.value)}>
            {#each others as other (other.steamId)}
                <option value={other.steamId}>{getAccountLabel(other)}{other.steamId === main ? " (main)" : ""}</option>
            {/each}
        </select>
    </label>
    <label>
        <input type="checkbox" checked={receiver.steamId === main} onchange={e => toggleMain(e.currentTarget.checked)}>
        Main account
    </label>
</div>
{#if !hasLink}
    <p>If {getAccountLabel(receiver)} isn't a Steam friend of this account, open Booster Pack Creator with {getAccountLabel(receiver)} once first.</p>
{/if}


<style>
    .accounts {
        display: flex;
        flex-wrap: wrap;
        gap: 12px 16px;
    }

    label {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
    }

    select {
        max-width: 100%;
        padding: 6px 8px;
        border: 1px solid var(--line, #000000);
        border-radius: 3px;
        background: var(--surface, #1b1d22);
        color: var(--text, #dfe3e6);
        font: inherit;
    }

    p {
        margin: 0;
    }

    @media (max-width: 700px) {
        select, label {
            min-height: 44px;
        }
    }
</style>
