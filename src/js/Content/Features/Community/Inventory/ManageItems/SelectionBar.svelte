<script lang="ts">
    import type {BulkAction} from "@Content/Features/Community/Inventory/ManageItems/bulk";

    interface Props {
        count: number,
        isWaiting?: boolean, // a press on the review buttons does nothing yet
        onreview: (action: BulkAction) => void,
        onclear: () => void
    }

    let { count, isWaiting = false, onreview, onclear }: Props = $props();
</script>


<div class="selection">
    <span role="status">{count.toLocaleString("en-US")} {count === 1 ? "item" : "items"} selected</span>
    <button type="button" class="btn_darkblue_white_innerfade btn_medium" class:btn_disabled={isWaiting} aria-disabled={isWaiting} onclick={() => onreview("sell")}><span>Review sale</span></button>
    <button type="button" class="btn_darkblue_white_innerfade btn_medium" class:btn_disabled={isWaiting} aria-disabled={isWaiting} onclick={() => onreview("gems")}><span>Review gems</span></button>
    <button type="button" class="btn_grey_grey btn_medium" onclick={onclear}><span>Clear selection</span></button>
</div>


<style>
    .selection {
        position: sticky;
        bottom: 0;
        z-index: 1;
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px 16px;
        margin-top: 16px;
        padding: 12px;
        border-top: 1px solid #1a9fff;
        background: #1b1d22;
        color: #ffffff;
    }

    /* The count and the way to clear it above the two actions */
    @media (max-width: 600px) {
        .selection {
            display: grid;
            grid-template-columns: 1fr 1fr;
        }

        .selection button:last-child {
            order: -1;
            justify-self: end;
        }

        .selection [role="status"] {
            order: -2;
        }
    }
</style>
