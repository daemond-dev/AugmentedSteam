<script lang="ts" module>
    import MarketPrices from "@Content/Features/Community/Inventory/Components/MarketPrices";

    const marketPrices: Map<string, MarketPrices> = new Map();
</script>

<script lang="ts">
    import { run } from 'svelte/legacy';

    import {
        __error,
        __instantSell,
        __instantSellDesc,
        __loading,
        __quickSell,
        __quickSellDesc,
        __quickSellVerify,
        __selling
    } from "@Strings/_strings";
    import {L} from "@Core/Localization/Localization";
    import SteamFacade from "@Content/Facades/SteamFacade";
    import type {MarketInfo} from "@Content/Features/Community/Inventory/CInventory";
    import Settings from "@Core/Storage/Settings.svelte";
    import LoadingElement from "@Content/Features/Common/LoadingElement.svelte";
    import RequestData from "@Content/Modules/Data/RequestData";
    import InventoryApiFacade from "@Content/Facades/InventoryApiFacade";
    import type UserInterface from "@Content/Modules/User/UserInterface";
    import SteamQueue, {RateLimitError} from "@Content/Modules/Market/SteamQueue";
    import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
    import MarketBids from "@Content/Modules/Market/MarketBids";
    import {HTTPError} from "@Core/Errors/Errors";
    import {onDestroy, untrack} from "svelte";

    interface Props {
        marketInfo: MarketInfo;
        user: UserInterface;
    }

    let { marketInfo, user }: Props = $props();

    const diff = Settings.quickinv_diff;

    let selling: boolean = $state(false);
    let status: string|null = $state(null);
    let isRenewed: boolean = $state(false);

    let qs_node = $state() as HTMLElement;
    let is_node = $state() as HTMLElement;

    async function clickHandler(e: MouseEvent, price: number): Promise<void> {
        e.preventDefault();

        // The page can stay open for hours, and the bid is what this sells for
        if (shown.isOld) {
            renew();
            return;
        }
        isRenewed = false;

        const item = marketInfo; // another one can be selected while this one is being sold
        selling = true;
        const sellPrice = await SteamFacade.getItemPriceFromTotal(price);
        if (!Number.isFinite(sellPrice) || sellPrice === 0) {
            selling = false;
            status = L(__error);
            throw new Error("Invalid sell price");
        }

        let result: {success?: boolean, message?: string, requires_confirmation?: number}|null = null;
        try {
            // https://github.com/SteamDatabase/SteamTracking/blob/13e4e0c8f8772ef316f73881af8c546218cf7117/steamcommunity.com/public/javascript/economy_v2.js#L4268
            // In the queue, so it isn't sent while Steam is limiting requests, and the queue hears about a new limit
            const response = await SteamQueue.run(async () => {
                const response = await RequestData.post("https://steamcommunity.com/market/sellitem/", {
                    sessionid: item.sessionId,
                    appid: String(item.globalId),
                    contextid: String(item.contextId),
                    assetid: item.assetId,
                    amount: "1", // TODO support stacked items, e.g. sack of gems
                    price: String(Math.floor(sellPrice))
                });
                if (response.status === 429) {
                    throw new HTTPError(429, "HTTP 429 for market/sellitem");
                }
                return response;
            });
            result = await response.json(); // fails when it's Steam's error page
        } catch(e) {
            console.error(e);
            if (e instanceof RateLimitError) {
                selling = false;
                status = e.message;
                return;
            }
        }

        if (!result?.success) {
            selling = false;
            status = result?.message ?? L(__error);
            return;
        }

        const {globalId, contextId, assetId} = item;
        if (!result.requires_confirmation) {
            const currency = CurrencyManager.currencyIdToCode(item.walletCurrency);
            await MarketBids.fillBid(globalId, item.hashName, currency, price).catch(e => console.error(e));
        }
        marketPrices.delete(`${item.appid}_${item.hashName}`); // the bid can be filled now

        if (globalId === 753) {
            // The saved list of items still has it
            InventoryApiFacade.removeAsset(user.steamId, assetId, item.hashName).catch(e => console.error(e));
        }

        // https://github.com/SteamDatabase/SteamTracking/blob/13e4e0c8f8772ef316f73881af8c546218cf7117/steamcommunity.com/public/javascript/economy_v2.js#L4368
        if (result.requires_confirmation) {
            selling = false;
            status = L(__quickSellVerify);
            return;
        }

        selling = false;
        status = "This item is up for sale."; // the buttons would sell it again
        document.getElementById(`${globalId}_${contextId}_${assetId}`)?.classList.add("btn_disabled");
    }

    function prices(marketInfo: MarketInfo): MarketPrices {
        const key = `${marketInfo.appid}_${marketInfo.hashName}`;

        let prices = marketPrices.get(key);
        if (!prices || prices.isOld) {
            prices = new MarketPrices(marketInfo);
            marketPrices.set(key, prices);
            // A failed one is asked for again the next time the item is selected
            const created = prices;
            prices.promise.catch(() => {
                if (marketPrices.get(key) === created) {
                    marketPrices.delete(key);
                }
            });
        }
        return prices;
    }

    // Read once: the panel is made again for every selected item
    const selected = untrack(() => marketInfo);
    let shown = $state.raw(prices(selected));
    untrack(() => shown.users++);

    function renew(): void {
        shown.users--;
        shown = prices(selected);
        shown.users++;
        isRenewed = true;
    }

    onDestroy(() => {
        // Its request would hold up the item that's selected now, and a sale. A later selection asks again.
        const key = `${selected.appid}_${selected.hashName}`;
        if (--shown.users <= 0 && shown.cancel() && marketPrices.get(key) === shown) {
            marketPrices.delete(key);
        }
    });

    $effect(() => {
        if (qs_node) {
            SteamFacade.vTooltip(`#as_qsell`);
        }

        if (is_node) {
            SteamFacade.vTooltip(`#as_isell`);
        }
    })
</script>


<div class="container">
    {#await shown.promise}
        <LoadingElement>{L(__loading)}</LoadingElement>
    {:then price}
        {#if price}
            {#if selling}
                <LoadingElement>{L(__selling)}</LoadingElement>
            {:else if status}
                {status}
            {:else}
                {#if isRenewed}
                    <div role="status">The prices were over 5 minutes old. Check the new ones before you sell.</div>
                {/if}
                <div class="es_qsell_ctn">
                    {#if price.high > 0 && price.high > price.low}
                        <button id="as_qsell" class="as-inv-btn"
                           data-tooltip-text={L(__quickSellDesc, {"modifier": diff})}
                           onclick={e => clickHandler(e, price.high)}
                           bind:this={qs_node}
                        >{L(__quickSell, {amount: price.highFormatted})}</button>
                    {/if}

                    {#if price.low > 0}
                        <button id="as_isell" class="as-inv-btn as-blue"
                           data-tooltip-text={L(__instantSellDesc)}
                           onclick={e => clickHandler(e, price.low)}
                           bind:this={is_node}
                        >{L(__instantSell, {amount: price.lowFormatted})}</button>
                    {/if}
                </div>
            {/if}
        {/if}
    {:catch e}
        {#if e instanceof RateLimitError}
            {e.message}
        {/if}
    {/await}
</div>

