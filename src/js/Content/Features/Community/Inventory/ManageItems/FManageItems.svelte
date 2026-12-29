<script lang="ts">
    import type UserInterface from "@Content/Modules/User/UserInterface";
    import ManageItemsPanel from "@Content/Features/Community/Inventory/ManageItems/ManageItemsPanel.svelte";
    import {mount, unmount} from "svelte";

    interface Props {
        user: UserInterface
    }

    let { user }: Props = $props();

    let isOpen: boolean = $state(false);
    let button = $state() as HTMLButtonElement;

    function open(): void {
        if (isOpen) {
            return;
        }
        isOpen = true;

        // Steam's header would cover it anywhere else
        const panel = mount(ManageItemsPanel, {
            target: document.body,
            props: {
                user,
                onclose: async () => {
                    isOpen = false;
                    await unmount(panel);
                    button.focus();
                }
            }
        });
    }
</script>


<button type="button" class="btn_darkblue_white_innerfade btn_medium" bind:this={button} onclick={open}>
    <span>Manage items</span>
</button>


<style>
    button {
        margin-right: 4px;
    }
</style>
