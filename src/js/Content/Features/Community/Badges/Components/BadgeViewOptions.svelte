<script lang="ts">
    import {L} from "@Core/Localization/Localization";
    import {__binderView, __theworddefault, __view} from "@Strings/_strings";
    import HoverDropdown from "@Content/Modules/Widgets/HoverDropdown.svelte";
    import BadgeControl from "@Content/Features/Community/Badges/Components/BadgeControl.svelte";

    interface Props {
        ondefault: () => void,
        onbinder: () => void
    }

    let {
        ondefault,
        onbinder
    }: Props = $props();

    let isBinder: boolean = $state(false);

    /** The address decides the view. It also changes with the back button. */
    export function update(isBinderView: boolean): void {
        isBinder = isBinderView;
    }
</script>


<BadgeControl label={L(__view)}>
    <HoverDropdown activeText={L(isBinder ? __binderView : __theworddefault)}>
        <li><button type="button" onclick={ondefault}>{L(__theworddefault)}</button></li>
        <li><button type="button" onclick={onbinder}>{L(__binderView)}</button></li>
    </HoverDropdown>
</BadgeControl>

