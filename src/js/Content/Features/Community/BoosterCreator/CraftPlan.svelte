<script lang="ts">
    import {getCraftPlan, getLeftOut, getSackMoves, type PlanAccount, type PlanLine, type PlanSkip} from "@Content/Features/Community/BoosterCreator/craftPlan";
    import {getBadgeUrl, getBidProfit, type PackRow} from "@Content/Features/Community/BoosterCreator/packList";
    import {formatAge, isOld} from "@Content/Modules/Market/age";
    import {getAccountLabel, type CraftAccount, type GemBalance} from "@Content/Modules/Market/CraftablePacks";
    import type {TMarketBid} from "@Content/Modules/Market/MarketBids";
    import {formatPackPrice} from "@Content/Modules/Market/packPrice";
    import {formatProfit, type GemBasis} from "@Content/Modules/Market/profit";
    import Price from "@Content/Modules/Currency/Price";

    const PageSize = 5; // of each account
    const MaxNames = 5; // names in one line
    const ReadyAge = 7 * 24 * 60 * 60 * 1000; // one that was left alone for longer isn't news

    interface Props {
        rows: PackRow[], // of all accounts
        accounts: Array<{steamId: string, name: string}>, // the one that's signed in comes first
        others: CraftAccount[],
        held: GemBalance|null, // of the one that's signed in
        sack: TMarketBid,
        currency: string,
        now: number,
        step: string|null, // what the button above the list loads next
        basis: GemBasis,
        canSwitch: (steamId: string) => boolean,
        switchTo: (steamId: string, appid: number) => void,
        pick: (row: PackRow) => void // in Steam's form
    }

    let { rows, accounts, others, held, sack, currency, now, step, basis, canSwitch, switchTo, pick }: Props = $props();

    const plan = $derived(getCraftPlan(rows, accounts.map(({steamId}, i) => (
        {steamId, gems: i === 0 ? held : others.find(other => other.steamId === steamId)?.gems ?? null}
    ))));
    const moves = $derived(getSackMoves(plan));
    const isEmpty = $derived(plan.every(({lines}) => lines.length === 0));
    const leftOut = $derived(getLeftOut(rows, accounts[0]!.steamId).map(({name}) => name));
    let isWhole: Record<string, boolean> = $state({}); // by Steam ID, whether all of its packs are shown

    // Crafted before and free again, with a profit. The time is a past one for exactly those.
    // A pack of the account that's signed in can only be crafted once Steam's form says so, that takes a reload.
    const ready = $derived(rows
        .filter(row => (getBidProfit(row) ?? 0) > 0 || (row.listProfit ?? 0) > 0)
        .flatMap(row => [
            ...row.isMine && row.availableAt === null ? [{steamId: accounts[0]!.steamId, readyAt: row.readyAt}] : [],
            ...row.others
        ].filter(({readyAt}) => readyAt && readyAt <= now && readyAt > now - ReadyAge)
            .map(({steamId}) => `${row.name} on ${getLabel(steamId)}`)));

    function getLabel(steamId: string): string {
        return getAccountLabel(accounts.find(account => account.steamId === steamId) ?? {steamId, name: ""});
    }

    function join(names: string[]): string {
        return names.length < 2 ? names.join() : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
    }

    function joinSome(names: string[]): string {
        return join(names.length > MaxNames ? [...names.slice(0, MaxNames), `${names.length - MaxNames} more`] : names);
    }

    function count(amount: number, unit: string, units: string = `${unit}s`): string {
        return `${amount.toLocaleString("en-US")} ${amount === 1 ? unit : units}`;
    }

    function getSkipNote({crafters, planned, reason, count: copies, soldLong, nextBid}: PlanSkip): string {
        const why = {
            "wanted": `Only ${copies} wanted.`,
            "next-bid": `The next bid is ${formatPackPrice((nextBid ?? 0) / 100, currency)} and leaves no profit.`,
            "unknown": "The next bid isn't known.",
            "sold": copies > 0 ? `Only ${copies} sold in 30 days.` : `None sold in 30 days, ${soldLong.toLocaleString("en-US")} in 90 days.`,
            "listed": `Your accounts had ${copies} for sale already.`
        }[reason];
        return `${count(planned, "copy", "copies")} for ${crafters} accounts. ${why}`;
    }

    function getGemsNote({balance, missing, spare}: PlanAccount): string {
        if (!balance) {
            return "How many gems it has isn't known yet. Open this page with this account once.";
        }
        const left = missing! > 0 ? `${count(missing!, "sack")} short` : spare! > 0 ? `${count(spare!, "sack")} to spare` : "enough for this plan";
        return `Has ${balance.tradable.toLocaleString("en-US")} gems that can be traded, ${left}.`
            + (balance.untradable > 0 ? ` Another ${balance.untradable.toLocaleString("en-US")} can't be traded, and a pack made with those can't be sold while that lasts.` : "");
    }

    /** What's still missing after the sacks that another account can spare */
    function getMissing({steamId, missing}: PlanAccount): number {
        return (missing ?? 0) - moves.filter(({to}) => to === steamId).reduce((sum, {sacks}) => sum + sacks, 0);
    }

    function formatSacks(sacks: number): string {
        return new Price(sacks * sack.lowestListing / 100, currency).toString();
    }
</script>


{#snippet game({row, isListed, price, profit, skipped}: PlanLine, isOwn: boolean)}
    <li>
        <div class="line">
            {#if isOwn}
                <button type="button" class="pick" title="Select this game in the form above" onclick={() => pick(row)}>{row.name}</button>
            {:else}
                <span>{row.name}</span>
            {/if}
            <span class="amount">{formatProfit(profit, currency)}</span>
            <a class="market btn_grey_grey btn_small_thin" href={getBadgeUrl(row.appid)}
               target="_blank" rel="noopener" aria-label="Badge page of {row.name}"><span>Badge</span></a>
        </div>
        <div class="note">
            {row.gems.toLocaleString("en-US")} gems, {isListed ? "if listed at" : "to a bid of"} {formatPackPrice(price / 100, currency)}
        </div>
        {#if !isListed && row.bidAt !== null && isOld(row.bidAt, now)}
            <div class="note">Bid loaded {formatAge(row.bidAt, now)}</div>
        {:else if isListed && row.salesAt !== null && isOld(row.salesAt, now)}
            <div class="note">Sales loaded {formatAge(row.salesAt, now)}</div>
        {/if}
        {#if skipped}
            <div class="note">{getSkipNote(skipped)}</div>
        {/if}
    </li>
{/snippet}

<section class="plan" aria-labelledby="as-craft-plan">
    <h4 id="as-craft-plan">Packs to craft today</h4>
    {#if isEmpty}
        <p class="note">{leftOut.length > 0 ? "No other pack that can be crafted today shows a profit yet." : "No pack that can be crafted today shows a profit yet."}{step ? ` Load ${step} to check more packs.` : ""}</p>
    {:else}
        <p class="note">
            These show a profit at the saved prices. Each account can craft a game once a day.
            A game is only there for both when the market takes both packs.
            {basis === "bid" ? "The gems are priced at a sack bid that has to be filled first." : basis === "held" ? "The profit is over what the gems would sell for." : ""}
        </p>
    {/if}
    {#if ready.length > 0}
        <p class="ready">
            Can be crafted again: {joinSome(ready)}.
        </p>
    {/if}
    {#if leftOut.length > 0}
        <p class="left-out">Left out because your accounts had enough for sale for a month: {joinSome(leftOut)}.</p>
    {/if}
    <div class="accounts">
        {#each plan as account, i (account.steamId)}
            {@const {steamId, lines, gems, bidProfit, listProfit} = account}
            {@const seen = others.find(other => other.steamId === steamId)?.savedAt}
            <div class="crafter" data-account={steamId}>
                <h5>{getLabel(steamId)}{i === 0 ? " (signed in)" : ""}</h5>
                {#if seen !== undefined}
                    <div class="note">Seen {formatAge(seen, now)}. It can have other gems and packs by now.</div>
                {/if}
                <div>{count(lines.length, "pack")}{lines.length > 0 ? `, ${count(gems, "gem")}` : ""}</div>
                {#if lines.some(({isListed}) => !isListed)}
                    <div class="amount">{formatProfit(bidProfit, currency)} from the saved bids</div>
                {/if}
                {#if lines.some(({isListed}) => isListed)}
                    <div class="amount">{formatProfit(listProfit, currency)} if listed, once somebody buys them</div>
                {/if}
                <div class="note gems">{getGemsNote(account)}</div>
                {#if lines.length > 0}
                    <ul>
                        {#each isWhole[steamId] ? lines : lines.slice(0, PageSize) as line (line.row.appid)}
                            {@render game(line, i === 0)}
                        {/each}
                    </ul>
                    {#if lines.length > PageSize && !isWhole[steamId]}
                        <button type="button" class="btn_grey_grey btn_medium" onclick={() => isWhole[steamId] = true}>
                            <span>Show {lines.length - PageSize} more</span>
                        </button>
                    {/if}
                    {#if i > 0}
                        {#if canSwitch(steamId)}
                            <button type="button" class="btn_grey_grey btn_medium" onclick={() => switchTo(steamId, lines[0]!.row.appid)}>
                                <span>Switch to {getLabel(steamId)}</span>
                            </button>
                        {:else}
                            <div>Sign in to {getLabel(steamId)} to craft these.</div>
                        {/if}
                    {/if}
                {/if}
            </div>
        {/each}
    </div>
    {#each moves as {from, to, sacks} (from + to)}
        <p class="sacks">
            {getLabel(from)} can spare {count(sacks, "sack")} of gems for {getLabel(to)}. A trade costs nothing.
            {sack.lowestListing > 0 ? `Buying ${sacks === 1 ? "it" : "them"} costs ${formatSacks(sacks)} at the lowest listing.` : ""}
        </p>
    {/each}
    {#each plan.filter(account => getMissing(account) > 0) as account (account.steamId)}
        {@const sacks = getMissing(account)}
        <p class="sacks">
            {getLabel(account.steamId)} {moves.some(({to}) => to === account.steamId) ? "still needs" : "needs"} {count(sacks, "more sack")} of gems.
            {sack.lowestListing > 0 ? `${sacks === 1 ? "It costs" : "They cost"} ${formatSacks(sacks)} at the lowest listing.` : ""}
            Gems from a sack bought on the market can't be traded for 7 days, and a pack made with them can't be sold until then.
        </p>
    {/each}
</section>


<style>
    .plan {
        margin: 0 0 16px;
        padding: 12px;
        background: rgba(0, 0, 0, 0.25);
    }

    h4, h5 {
        margin: 0;
        color: #ffffff;
        font-size: 14px;
        font-weight: normal;
    }

    p {
        margin: 4px 0 8px;
    }

    .accounts {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
        gap: 16px;
        margin: 12px 0;
    }

    ul {
        margin: 8px 0;
        padding: 0;
        list-style: none;
    }

    li {
        padding: 6px 0;
        border-top: 1px solid #32363f;
    }

    .line {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
    }

    .pick {
        padding: 0;
        border: 0;
        background: none;
        color: #66c0f4;
        font: inherit;
        text-align: left;
        cursor: pointer;
    }

    .pick:hover {
        text-decoration: underline;
    }

    .note {
        color: #acb2b8;
    }

    .amount {
        color: #a4d007;
    }

    .line > :first-child {
        min-width: 0;
        margin-right: auto;
        overflow-wrap: anywhere;
    }

    .line .amount, .line .market {
        flex: none;
    }
</style>
