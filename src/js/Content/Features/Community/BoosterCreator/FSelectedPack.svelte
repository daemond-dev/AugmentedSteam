<script lang="ts">
    import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
    import Price from "@Content/Modules/Currency/Price";
    import ItemPrices from "@Content/Modules/Market/ItemPrices";
    import MarketBids, {ItemNotFoundError, type TMarketBid} from "@Content/Modules/Market/MarketBids";
    import SoldCounts from "@Content/Modules/Market/SoldCounts";
    import {RateLimitError} from "@Content/Modules/Market/SteamQueue";
    import {getPackHash, PacksChanged, type Pack} from "@Content/Features/Community/BoosterCreator/packList";
    import {onMount} from "svelte";

    const CommunityAppid = 753;
    const SelectDelay = 600; // the arrow keys go through many games

    interface Props {
        packs: Pack[],
        country: string
    }

    let { packs, country }: Props = $props();

    const currency = CurrencyManager.storeCurrency;

    let pack = $state.raw<Pack|null>(null);
    let hash: string = $state("");
    let bid: TMarketBid|null = $state.raw(null);
    let sold: number|null = $state(null);
    let isMissing: boolean = $state(false);
    let error: string|null = $state(null);
    let abort: AbortController|null = null;

    const link = $derived(isMissing
        ? `https://steamcommunity.com/market/search?category_item_class=item_class_5&category_Game=app_${pack?.appid}&appid=753`
        : `https://steamcommunity.com/market/listings/${CommunityAppid}/${encodeURIComponent(hash)}`);

    function format(amount: number, currency: string): string {
        return new Price(amount / 100, currency).toString();
    }

    /** One request has the lowest price, the highest bid and how many there are of both */
    async function loadBid(selected: Pack, signal: AbortSignal): Promise<void> {
        try {
            const loaded = await MarketBids.getSavedOrFetch(CommunityAppid, hash, undefined, {currency, signal});
            if (!signal.aborted) {
                bid = loaded;
            }
        } catch (e) {
            if (!(e instanceof ItemNotFoundError) || signal.aborted) {
                throw e;
            }

            // The pack of a renamed game keeps its old name, a search finds it if one is for sale
            await ItemPrices.loadPacks([{appid: selected.appid, hash}], undefined, signal);
            const found = (await ItemPrices.getSavedPacks()).get(selected.appid);
            signal.throwIfAborted();
            if (!found || found.hash === hash) {
                isMissing = true;
                return;
            }
            hash = found.hash;
            const loaded = await MarketBids.getSavedOrFetch(CommunityAppid, hash, undefined, {currency, signal});
            if (!signal.aborted) {
                bid = loaded;
            }
        }
    }

    async function load(selected: Pack|null, delay: number): Promise<void> {
        abort?.abort();
        const controller = abort = new AbortController();
        const {signal} = controller;

        pack = selected;
        bid = null;
        sold = null;
        isMissing = false;
        error = null;
        hash = selected ? getPackHash(selected) : "";
        if (!selected) {
            return;
        }

        try {
            const saved = (await ItemPrices.getSavedPacks()).get(selected.appid)?.hash ?? hash;
            const [savedBid, savedSold] = await Promise.all([
                MarketBids.getSaved(CommunityAppid, saved),
                SoldCounts.getSaved(CommunityAppid, saved)
            ]);
            if (signal.aborted) {
                return;
            }
            hash = saved;
            bid = savedBid?.currency === currency ? savedBid : null;
            sold = savedSold;
            if (bid && sold !== null) {
                return;
            }

            await new Promise(resolve => setTimeout(resolve, delay));
            signal.throwIfAborted();
            if (!bid) {
                await loadBid(selected, signal);
                signal.throwIfAborted();
            }
            if (sold === null && !isMissing) {
                const loaded = await SoldCounts.getSavedOrFetch(CommunityAppid, hash, country, {signal});
                signal.throwIfAborted();
                sold = loaded;
            }
            window.dispatchEvent(new Event(PacksChanged));
        } catch (e) {
            if (!signal.aborted) {
                console.error(e);
                error = e instanceof RateLimitError ? e.message : "Couldn't load the prices. Wait a minute, then try again.";
            }
        }
    }

    onMount(() => {
        // Steam's form keeps the game it shows in the address, however it was picked
        const update = () => {
            const appid = parseInt(location.hash.slice(1));
            if (appid !== pack?.appid) {
                load(packs.find(pack => pack.appid === appid) ?? null, SelectDelay);
            }
        };
        update();
        window.addEventListener("hashchange", update);
        return () => {
            window.removeEventListener("hashchange", update);
            abort?.abort();
        };
    });
</script>


{#if pack}
    <section aria-label="Market prices for {pack.name}">
        <a href={link} target="_blank">{isMissing ? "Search the market for this game" : "View on the market"}</a>
        {#if isMissing}
            <p>This pack wasn't found on the market. The game may have been renamed.</p>
        {:else}
            <dl>
                <dt>Lowest price</dt>
                <dd>
                    {#if bid}
                        {bid.lowestListing > 0 ? format(bid.lowestListing, bid.currency) : "None for sale"}
                        {#if bid.lowestListing > 0 && bid.forSale !== undefined}
                            <span>{bid.forSale.toLocaleString("en-US")} for sale</span>
                        {/if}
                    {:else if !error}
                        Loading…
                    {/if}
                </dd>
                <dt>Highest bid</dt>
                <dd>
                    {#if bid}
                        {bid.amount > 0 ? format(bid.amount, bid.currency) : "No bids"}
                        {#if bid.amount > 0 && bid.wanted !== undefined}
                            <span title="How many copies people want to buy, at any price">{bid.wanted.toLocaleString("en-US")} wanted</span>
                        {/if}
                    {:else if !error}
                        Loading…
                    {/if}
                </dd>
                <dt>Sold in 24 hours</dt>
                <dd>{sold !== null ? sold.toLocaleString("en-US") : error ? "" : "Loading…"}</dd>
            </dl>
        {/if}
        {#if error}
            <p role="alert">{error}</p>
            <button type="button" class="btn_grey_grey btn_medium" onclick={() => load(pack, 0)}><span>Try again</span></button>
        {/if}
    </section>
{/if}


<style>
    section {
        margin: 12px 0 24px;
        color: #dfe3e6;
        font-size: 14px;
        text-align: left;
    }

    a {
        color: #66c0f4;
    }

    a:hover {
        text-decoration: underline;
    }

    dl {
        display: grid;
        grid-template-columns: auto 1fr;
        gap: 4px 16px;
        margin: 8px 0 0;
    }

    dt {
        color: #acb2b8;
    }

    dd {
        margin: 0;
        color: #ffffff;
    }

    dd span {
        margin-left: 8px;
        color: #acb2b8;
    }

    p {
        margin: 8px 0;
    }
</style>
