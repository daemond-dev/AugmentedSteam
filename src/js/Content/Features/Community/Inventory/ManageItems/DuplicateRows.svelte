<script lang="ts">
    import {canSelect, type Selection} from "@Content/Features/Community/Inventory/ManageItems/bulk";
    import DuplicateNotes from "@Content/Features/Community/Inventory/ManageItems/DuplicateNotes.svelte";
    import type {DuplicateValue} from "@Content/Features/Community/Inventory/ManageItems/duplicateValues";
    import type {Duplicate} from "@Content/Features/Community/Inventory/ManageItems/itemList";
    import Price from "@Content/Modules/Currency/Price";

    interface Props {
        items: Duplicate[],
        values: ReadonlyMap<string, DuplicateValue>, // empty when the fees aren't known
        selection: Selection,
        onselect: (hash: string, copies: number) => void
    }

    let { items, values, selection, onselect }: Props = $props();

    /** What that many extra copies bring */
    function formatTotal(value: DuplicateValue|undefined, copies: number|null|undefined): string {
        return value?.each && copies
            ? `${value.each.isSure ? "" : "Up to "}${new Price(value.each.received * copies / 100).toString()}`
            : "";
    }
</script>


<table>
    <thead>
        <tr>
            <th>Item</th>
            <th class="number">Copies</th>
            <th class="number">Extra, keep 1</th>
            <th class="number">Extra, keep for badge</th>
            <th class="number">Selected</th>
        </tr>
    </thead>
    <tbody>
        {#each items as {item, copies, extra, extraAfterBadge} (item.hash)}
            {@const value = values.get(item.hash)}
            {@const totalAfterOne = formatTotal(value, value?.afterOne)}
            {@const totalAfterBadge = formatTotal(value, value?.afterBadge)}
            <tr>
                <td>
                    {item.name} <span>{item.typeName}</span>
                    {#if value}<DuplicateNotes {value} />{/if}
                </td>
                <td class="number">{copies}</td>
                <td class="number">{extra}{#if totalAfterOne}<span class="total">{totalAfterOne}</span>{/if}</td>
                <td class="number">
                    {#if extraAfterBadge === "unknown"}
                        <span>Unknown</span>
                    {:else if extraAfterBadge === "outdated"}
                        <span>Refresh to see</span>
                    {:else}
                        {extraAfterBadge ?? ""}{#if totalAfterBadge}<span class="total">{totalAfterBadge}</span>{/if}
                    {/if}
                </td>
                <td class="number">
                    {#if canSelect(item)}
                        <input type="number" min="0" max={copies} value={Math.min(selection.get(item.hash) ?? 0, copies)}
                               aria-label="Selected copies of {item.name}"
                               onchange={e => {
                                   const value = Math.min(Math.max(Math.floor(e.currentTarget.valueAsNumber) || 0, 0), copies);
                                   e.currentTarget.value = String(value);
                                   onselect(item.hash, value);
                               }}>
                    {/if}
                </td>
            </tr>
        {/each}
    </tbody>
</table>


<style>
    table {
        width: 100%;
        border-collapse: collapse;
        table-layout: fixed;
        color: #dfe3e6;
    }

    th, td {
        padding: 5px 8px;
        text-align: left;
        vertical-align: top;
    }

    .total {
        display: block;
        font-size: 0.9em;
    }

    th {
        color: #acb2b8;
        font-weight: normal;
    }

    tbody tr {
        border-top: 1px solid #32363f;
    }

    .number {
        width: 130px;
        text-align: right;
    }

    span {
        color: #acb2b8;
    }

    input {
        width: 60px;
        padding: 3px 6px;
        border: 1px solid #000000;
        border-radius: 3px;
        background: #1b1d22;
        color: #dfe3e6;
        font: inherit;
        text-align: right;
    }
</style>
