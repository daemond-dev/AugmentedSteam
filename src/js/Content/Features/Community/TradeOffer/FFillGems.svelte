<script lang="ts">
    import type {GemTransfer} from "@Content/Modules/Market/GemTransfer";
    import {onMount} from "svelte";

    interface Props {
        transfer: GemTransfer
    }

    interface Result {
        sacks: number,
        gems: number,
        items: number,
        problem: "account"|"offer"|"load"|null
    }

    let { transfer }: Props = $props();

    const AnswerTime = 15 * 1000;
    const GemsPerSack = 1000;

    let hasStarted = false;
    let result: Result|null = $state(null);

    function isShort({sacks, gems, items}: Result): boolean {
        const {kind, amount} = transfer;
        return (kind === "items" ? items : kind === "sacks" ? sacks : kind === "gems" ? gems : sacks * GemsPerSack + gems) < amount;
    }

    function format({sacks = 0, gems = 0, items = 0}: Partial<Result>): string {
        return [
            ...items > 0 ? [`${items.toLocaleString("en-US")} ${items === 1 ? "pack" : "packs"}`] : [],
            ...sacks > 0 ? [`${sacks.toLocaleString("en-US")} ${sacks === 1 ? "sack" : "sacks"} of gems`] : [],
            ...gems > 0 ? [`${gems.toLocaleString("en-US")} ${gems === 1 ? "gem" : "gems"}`] : []
        ].join(" and ");
    }

    const wanted = $derived(format({[transfer.kind === "value" ? "gems" : transfer.kind]: transfer.amount}));
    const count = ({sacks, gems, items}: Result) => sacks + gems + items;

    onMount(() => {
        const onState = (e: Event) => {
            hasStarted = true;
            result = JSON.parse((e as CustomEvent<string>).detail);
        };
        document.addEventListener("as_trade_fill_state", onState);
        document.dispatchEvent(new CustomEvent("as_trade_fill", {detail: JSON.stringify(transfer)}));
        const timer = setTimeout(() => {
            if (!hasStarted) {
                result = {sacks: 0, gems: 0, items: 0, problem: "load"};
            }
        }, AnswerTime);
        return () => {
            clearTimeout(timer);
            document.removeEventListener("as_trade_fill_state", onState);
        };
    });
</script>


<div class="fill" role="status">
    {#if !result}
        Adding {wanted}…
    {:else if result.problem === "account"}
        This offer was filled in with another account. Sign in to that account, then fill it in again.
    {:else if result.problem === "offer"}
        This offer already has items in it, so nothing was added.
    {:else if !isShort(result)}
        Added {format(result)}.
    {:else}
        {#if count(result) === 0}
            Couldn't add {wanted}.
        {:else if transfer.kind === "value"}
            Added {format(result)}, not {wanted}.
        {:else}
            Added {count(result).toLocaleString("en-US")} of {wanted}.
        {/if}
        {result.problem === "load" ? "Your inventory didn't load. Reload it below, then add the rest." : "You have no more that can be traded."}
    {/if}
</div>


<style>
    .fill {
        margin-bottom: 10px;
        padding: 10px 12px;
        background: rgba(0, 0, 0, 0.3);
        color: #dfe3e6;
        font-size: 14px;
    }
</style>
