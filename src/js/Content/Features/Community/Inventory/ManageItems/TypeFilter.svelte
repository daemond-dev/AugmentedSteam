<script lang="ts">
    import {getChosenTypes} from "@Content/Features/Community/Inventory/ManageItems/itemList";
    import TickFilter from "@Content/Features/Community/Inventory/ManageItems/TickFilter.svelte";

    interface Props {
        types: ReadonlyArray<readonly [type: string, name: string]>,
        /** Empty for all types */
        selected: string[]
    }

    let {types, selected = $bindable()}: Props = $props();

    const chosen = $derived(getChosenTypes(types, selected));
    const summary = $derived(chosen.length === 0
        ? "All types"
        : chosen.length === 1
            ? types.find(([type]) => type === chosen[0])![1]
            : `${chosen.length} types`);

    function toggle(type: string): void {
        selected = chosen.includes(type) ? chosen.filter(value => value !== type) : [...chosen, type];
    }
</script>


<TickFilter label="Type" {summary}>
    <label>
        <input type="checkbox" checked={chosen.length === 0} onchange={e => {
            selected = [];
            e.currentTarget.checked = true; // it can only be cleared by choosing a type
        }}>
        All types
    </label>
    {#each types as [type, name] (type)}
        <label><input type="checkbox" checked={chosen.includes(type)} onchange={() => toggle(type)}> {name}</label>
    {/each}
</TickFilter>
