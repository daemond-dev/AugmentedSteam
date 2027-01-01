<script lang="ts">
    import type {ItemFilter} from "@Content/Features/Community/Inventory/ManageItems/itemList";
    import TickFilter from "@Content/Features/Community/Inventory/ManageItems/TickFilter.svelte";

    type Key = "foilOnly"|"tradableOnly"|"marketableOnly"|"moreAsGemsOnly";

    interface Props {
        filter: ItemFilter,
        canCompare: boolean // false when Steam's fees aren't known for the user's currency
    }

    let {filter = $bindable(), canCompare}: Props = $props();

    const Names: Array<[Key, string]> = [
        ["foilOnly", "Foil only"],
        ["tradableOnly", "Tradable only"],
        ["marketableOnly", "Marketable only"],
        ["moreAsGemsOnly", "Worth more as gems"]
    ];

    const options = $derived(Names.filter(([key]) => canCompare || key !== "moreAsGemsOnly"));
    const chosen = $derived(options.filter(([key]) => filter[key]));
    const summary = $derived(chosen.length === 0 ? "All items" : chosen.length === 1 ? chosen[0]![1] : `${chosen.length} filters`);

    function clear(): void {
        for (const [key] of Names) {
            filter[key] = false;
        }
    }
</script>


<TickFilter label="Show" {summary}>
    <label>
        <input type="checkbox" checked={chosen.length === 0} onchange={e => {
            clear();
            e.currentTarget.checked = true; // it can only be cleared by choosing another one
        }}>
        All items
    </label>
    {#each options as [key, name] (key)}
        <label><input type="checkbox" bind:checked={filter[key]}> {name}</label>
    {/each}
</TickFilter>
