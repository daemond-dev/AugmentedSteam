import Feature from "@Content/Modules/Context/Feature";
import type CInventory from "@Content/Features/Community/Inventory/CInventory";
import self_ from "@Content/Features/Community/Inventory/ManageItems/FManageItems.svelte";
import {mount} from "svelte";
import {MountTargetError} from "@Core/Errors/Errors";
import Settings from "@Core/Storage/Settings.svelte";

export default class FManageItems extends Feature<CInventory> {

    override async isEnabled(): Promise<boolean> {
        return Settings.misc_community && this.context.myInventory;
    }

    override async apply(): Promise<void> {
        const target = document.querySelector(".inventory_rightnav");
        if (!target) {
            throw new MountTargetError();
        }

        mount(self_, {
            target,
            anchor: target.firstElementChild ?? undefined,
            props: {
                user: this.context.user
            }
        });
    }
}
