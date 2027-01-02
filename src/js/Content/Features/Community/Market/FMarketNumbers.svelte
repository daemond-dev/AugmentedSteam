<script lang="ts">
    import type {FlipNumbers, GemCost, UsualPrice} from "@Content/Features/Community/Market/FMarketNumbers";
    import {formatAge} from "@Content/Modules/Market/age";
    import {CardsPerBooster} from "@Content/Modules/Market/GemCosts";
    import {formatPackPrice} from "@Content/Modules/Market/packPrice";

    interface Numbers {
        isPack: boolean,
        flip: FlipNumbers|null,
        usual: UsualPrice|null, // for booster packs
        gems: GemCost|null, // for booster packs and normal cards
        volume: number|null // sold in 24 hours
    }

    interface Props {
        numbers: Numbers
    }

    const props: Props = $props();

    let newer: Numbers|null = $state.raw(null); // what came after it was mounted
    const {isPack, flip, usual, gems, volume} = $derived(newer ?? props.numbers);

    let gemPrice: string = $state(""); // of the pack, or of one card

    $effect(() => {
        const promise = gems?.price;
        gemPrice = "";
        promise?.then(price => {
            if (price && promise === gems?.price) {
                gemPrice = isPack ? formatPackPrice(price.value, price.currency) : price.toString();
            }
        }).catch(() => {}); // the gems are still useful without it
    });

    const gemText = $derived(gems
        ? `${Math.round(isPack ? gems.booster.gems : gems.booster.gems / CardsPerBooster).toLocaleString("en-US")} gems${gemPrice ? ` (${gemPrice})` : ""}`
        : "");

    const ways = $derived.by(() => {
        const list: Array<{profit: string, text: string}> = [];
        if (usual?.profit) {
            list.push({profit: usual.profit, text: `Buy the lowest listing, sell at ${usual.next ? `the next one, ${usual.next}` : "the usual price"}`});
        }
        const sale = flip ? `sell at ${flip.sell}, ${flip.sell === flip.usual ? "the usual price" : "the lowest listing"}` : "";
        if (flip?.profit) {
            list.push({profit: flip.profit, text: `Bid ${flip.bid}, ${sale}${flip.stepProfit ? ` (${flip.stepProfit} with Bid Lowest+)` : ""}`});
        }
        for (const {profit, isListed} of gems?.crafts ?? []) {
            list.push({profit, text: `Craft for ${gems!.booster.isCertain ? "" : "about "}${gemText}, ${isListed ? sale : "sell to the highest bid"}`});
        }
        return list;
    });

    const sold = $derived.by(() => {
        const parts = [
            ...volume === null ? [] : [`${volume.toLocaleString("en-US")} in 24 hours`],
            ...flip ? [`${flip.count.toLocaleString("en-US")} in 30 days`] : [],
            ...flip && (flip.isSellingLess || flip.isTooFew) ? [`${flip.longCount.toLocaleString("en-US")} in 90 days`] : []
        ];
        return parts.length > 0 ? `Sold: ${parts.join(", ")}${flip?.oldSalesAt ? `, loaded ${formatAge(flip.oldSalesAt, Date.now())}` : ""}` : "";
    });

    const stock = $derived(flip && flip.count > 0 ? [
        ...flip.forSale ? [`For sale: ${getDays(flip.forSale, flip.perDay)} of sales`] : [],
        ...flip.wanted ? [`Wanted: ${getDays(flip.wanted, flip.perDay)} of sales`] : []
    ] : []);

    export function update(next: Numbers): void {
        newer = next;
    }

    let node = $state() as HTMLElement;

    export function isConnected(): boolean {
        return node?.isConnected ?? true; // not set until the first render
    }

    function getDays(copies: number, perDay: number): string {
        const days = copies / perDay;
        return days < 1 ? "under a day" : days < 1.5 ? "1 day" : `${Math.round(days).toLocaleString("en-US")} days`;
    }
</script>


<div class="as-numbers" bind:this={node}>
    {#if ways.length > 0}
        <div class="group">
            <div class="head">Profit after fees</div>
            {#each ways as {profit, text} (text)}
                <div class="way"><strong class:profit={profit.startsWith("+")}>{profit}</strong><span>{text}</span></div>
            {/each}
        </div>
    {/if}
    <div class="group">
        {#if flip?.usual}
            <div title="The lowest of what people usually paid in the last 30 days, in the last 90 days and for the last few copies.">Usual price: {flip.usual}</div>
        {:else if flip?.isTooFew}
            <div>Too few sold to say what people pay</div>
        {:else if flip}
            <div>Couldn't read the sale prices. Reload this page to try again.</div>
        {/if}
        {#if usual && !usual.profit && usual.ratio !== null}
            <div>Lowest listing is {usual.ratio.toFixed(1)} times what people usually pay</div>
        {/if}
        {#if flip && !flip.bid}
            <div>No buy orders</div>
        {/if}
        {#if sold}
            <div>{sold}</div>
        {/if}
        {#each stock as text (text)}
            <div>{text}</div>
        {/each}
        {#if gems && gems.crafts.length === 0}
            <div title={isPack
                ? `6,000 gems divided by the ${gems.booster.setSize} cards ${gems.booster.isCertain ? "in the set" : "found on the market"}.`
                : `A booster pack costs ${gems.booster.gems.toLocaleString("en-US")} gems and holds ${CardsPerBooster} random cards. This is the average for one card.`}>
                {isPack && gems.booster.isCertain ? "Gem cost" : "Estimated gem cost"}: {gemText}
            </div>
        {/if}
        {#if flip?.isOwnBid}
            <div>The highest bid may be from one of your accounts</div>
        {/if}
        {#if flip?.own}
            <div>You had {flip.own.copies.toLocaleString("en-US")} for sale {formatAge(flip.own.loadedAt, Date.now())}</div>
        {/if}
    </div>
</div>


<style>
    .as-numbers {
        display: flex;
        flex-direction: column;
        gap: 10px;
        margin-top: 8px;
        font-size: var(--text-size-4);
        text-align: left;
    }

    .group {
        display: flex;
        flex-direction: column;
        gap: 2px;
    }

    .head {
        color: #ffffff;
    }

    .way {
        display: grid;
        grid-template-columns: 4.5em 1fr;
        gap: 8px;
    }

    strong {
        font-weight: 700;
    }

    .profit {
        color: #a4d007;
    }
</style>
