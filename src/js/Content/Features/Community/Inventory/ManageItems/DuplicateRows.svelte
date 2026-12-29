<script lang="ts">
    import type {Duplicate} from "@Content/Features/Community/Inventory/ManageItems/itemList";

    interface Props {
        items: Duplicate[]
    }

    let { items }: Props = $props();
</script>


<table>
    <thead>
        <tr>
            <th>Item</th>
            <th class="number">Copies</th>
            <th class="number">Extra after 1</th>
            <th class="number">Extra after badge</th>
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
</style>
