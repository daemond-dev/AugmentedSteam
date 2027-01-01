<script lang="ts">
    import AccountPicker from "@Content/Features/Community/TradeOffer/AccountPicker.svelte";
    import GemTransfers, {type GemKind} from "@Content/Modules/Market/GemTransfer";

    interface Props {
        accounts: Array<{steamId: string, name: string}> // the one that's signed in comes first
    }

    let { accounts }: Props = $props();

    const Kinds: Array<{key: GemKind, label: string}> = [
        {key: "sacks", label: "Sacks of 1,000"},
        {key: "gems", label: "Loose gems"}
    ];

    let to = $state("");
    let kind: GemKind = $state("sacks");
    let amount: number|null = $state(1);

    const isValid = $derived(amount !== null && Number.isInteger(amount) && amount > 0);

    function submit(e: SubmitEvent): void {
        e.preventDefault();
        if (isValid && to) {
            GemTransfers.open({from: accounts[0]!.steamId, to, kind, amount: amount!});
        }
    }
</script>


<details>
    <summary>Send gems to another account</summary>
    <form onsubmit={submit}>
        <AccountPicker {accounts} bind:to />
        <label>
            Amount
            <input type="number" inputmode="numeric" min="1" step="1" required bind:value={amount}>
        </label>
        <fieldset>
            <legend>Send as</legend>
            {#each Kinds as {key, label} (key)}
                <label><input type="radio" name="as-send-gems" value={key} bind:group={kind}> {label}</label>
            {/each}
        </fieldset>
        <button type="submit" class="btn_blue_steamui btn_medium" disabled={!isValid}><span>Fill in trade offer</span></button>
    </form>
</details>


<style>
    details {
        margin-bottom: 12px;
    }

    summary {
        width: fit-content;
        padding: 6px 0;
        color: #acb2b8;
        cursor: pointer;
    }

    form {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 12px 16px;
        padding: 8px 0;
    }

    label, fieldset {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
    }

    fieldset {
        gap: 8px 16px;
        margin: 0;
        padding: 0;
        border: 0;
    }

    legend {
        float: left;
        padding: 0;
    }

    input[type="number"] {
        width: 90px;
        padding: 6px 8px;
        border: 1px solid #000000;
        border-radius: 3px;
        background: #1b1d22;
        color: #dfe3e6;
        font: inherit;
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
        input[type="number"], button {
            min-height: 44px;
        }

        fieldset label {
            min-height: 44px;
        }
    }
</style>
