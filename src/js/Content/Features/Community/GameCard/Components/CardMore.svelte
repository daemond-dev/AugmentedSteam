<script lang="ts">
    import {__viewFoilBadge, __viewNormalBadge, __visitStore, __visitTradeForum} from "@Strings/_strings";
    import {L} from "@Core/Localization/Localization";
    import HoverDropdown from "@Content/Modules/Widgets/HoverDropdown.svelte";
    import type CardMenu from "@Content/Features/Community/GameCard/CardMenu.svelte";

    interface Props {
        menu: CardMenu,
        appid: number,
        isFoil: boolean
    }

    let { menu, appid, isFoil }: Props = $props();

    const otherBadge = $derived.by(() => {
        const url = new URL(window.location.href);
        if (isFoil) {
            url.searchParams.delete("border");
        } else {
            url.searchParams.set("border", "1");
        }
        return url.href;
    });
</script>


<div class="as-card-more">
    <HoverDropdown activeText="More">
        {#each menu.items as {text, run} (text)}
            <li><button type="button" onclick={run}>{text}</button></li>
        {/each}
        <li><a href={otherBadge}>{L(isFoil ? __viewNormalBadge : __viewFoilBadge)}</a></li>
        <li><a href="https://store.steampowered.com/app/{appid}/">{L(__visitStore)}</a></li>
        <li><a href="https://steamcommunity.com/app/{appid}/tradingforum/">{L(__visitTradeForum)}</a></li>
    </HoverDropdown>
</div>


<style>
    .as-card-more {
        display: inline-block;
        margin-left: 6px;
        vertical-align: top;
        text-align: left;
    }

    /* As tall as Steam's buttons next to it */
    .as-card-more :global(.as-active) {
        padding: 0 15px;
        border-radius: 2px;
        font-size: 15px;
        line-height: 32px;
    }
</style>
