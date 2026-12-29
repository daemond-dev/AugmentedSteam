<script lang="ts">
    import {canSelect, type Selection} from "@Content/Features/Community/Inventory/ManageItems/bulk";
    import type {Duplicate} from "@Content/Features/Community/Inventory/ManageItems/itemList";

    interface Props {
        items: Duplicate[],
        selection: Selection,
        onselect: (hash: string, copies: number) => void
    }

    let { items, selection, onselect }: Props = $props();
</script>


<table>
    <thead>
        <tr>
            <th>Item</th>
            <th class="number">Copies</th>
            <th class="number">Extra after 1</th>
            <th class="number">Extra after badge</th>
            <th class="number">Selected</th>
        </tr>
    </thead>
    <tbody>
        {#each items as {item, copies, extra, extraAfterBadge} (item.hash)}
            <tr>
                <td>{item.name} <span>{item.typeName}</span></td>
                <td class="number">{copies}</td>
                <td class="number">{extra}</td>
                <td class="number">
                    {#if extraAfterBadge === "unknown"}
                        <span>Unknown</span>
                    {:else if extraAfterBadge === "outdated"}
                        <span>Refresh to see</span>
                    {:else}
                        {extraAfterBadge ?? ""}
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
