<script lang="ts">
    import {countSlow, getCraftPlan, getLeftOut, getSackMoves, isSoldWeekly, type PlanAccount, type PlanLine, type PlanSkip} from "@Content/Features/Community/BoosterCreator/craftPlan";
    import {getBadgeUrl, getBidProfit, getMarketUrl, type PackRow} from "@Content/Features/Community/BoosterCreator/packList";
    import {formatAge, formatAgeRange, isOld} from "@Content/Modules/Market/age";
    import {getAccountLabel, type CraftAccount, type GemBalance} from "@Content/Modules/Market/CraftablePacks";
    import type {TMarketBid} from "@Content/Modules/Market/MarketBids";
    import GemTransfers from "@Content/Modules/Market/GemTransfer";
    import {formatPackPrice} from "@Content/Modules/Market/packPrice";
    import {formatProfit, getSackPrice, type GemBasis} from "@Content/Modules/Market/profit";
    import Price from "@Content/Modules/Currency/Price";

    const PageSize = 5; // of each account
    const MaxNames = 5; // names in one line
    const ReadyAge = 7 * 24 * 60 * 60 * 1000; // one that was left alone for longer isn't news

    interface Props {
        rows: PackRow[], // of all accounts
        accounts: Array<{steamId: string, name: string}>, // the one that's signed in comes first
        shown: string, // the Steam ID of the picked account, empty for all. The plan is still made for all of them.
        others: CraftAccount[],
        held: GemBalance|null, // of the one that's signed in
        sack: TMarketBid,
        currency: string,
        now: number,
        step: string|null, // what the button above the list loads next
        basis: GemBasis,
        isStale: (row: PackRow, key: "profit"|"listProfit") => boolean, // it's shown less certain then
        canSwitch: (steamId: string) => boolean,
        switchTo: (steamId: string, appid: number) => void,
        pick: (row: PackRow) => void // in Steam's form
    }

    let { rows, accounts, shown, others, held, sack, currency, now, step, basis, isStale, canSwitch, switchTo, pick }: Props = $props();

    const heldPrice = $derived(basis === "held" ? getSackPrice(sack, "held") : null);
    const plan = $derived(getCraftPlan(rows, accounts.map(({steamId}, i) => (
        {steamId, gems: i === 0 ? held : others.find(other => other.steamId === steamId)?.gems ?? null}
    )), heldPrice === null ? null : {held: heldPrice, bought: getSackPrice(sack, "listing")}));
    // What a missing sack costs, a picked buy order is a way to get one too
    const sackPrice = $derived(getSackPrice(sack, basis === "bid" ? "bid" : "listing"));
    const sackSource = $derived(basis === "bid" ? "by sack bid" : "at the lowest listing");
    const moves = $derived(getSackMoves(plan));
    const isEmpty = $derived(plan.every(({lines}) => lines.length === 0));
    const leftOut = $derived(getLeftOut(rows, accounts[0]!.steamId).map(({name}) => name));
    const slow = $derived(countSlow(rows, accounts[0]!.steamId));
    let isWhole: Record<string, boolean> = $state({}); // by Steam ID, whether all of its packs are shown

    // Crafted before and free again, with a profit. The time is a past one for exactly those.
    // A pack of the account that's signed in can only be crafted once Steam's form says so, that takes a reload.
    const ready = $derived(rows
        .filter(row => (getBidProfit(row) ?? 0) > 0 || ((row.listProfit ?? 0) > 0 && isSoldWeekly(row)))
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

    function getSkipNote({crafters, planned, reason, count: copies, nextBid}: PlanSkip): string {
        const why = {
            "wanted": `Only ${copies} wanted.`,
            "next-bid": `The next bid is ${formatPackPrice((nextBid ?? 0) / 100, currency)} and leaves no profit.`,
            "unknown": "The next bid isn't known.",
            "sold": `Only ${copies} sold in 30 days.`,
            "slow": "It sells less than once a week.",
            "gems": "With bought gems there's no profit.",
            "listed": `Your accounts had ${copies} for sale already.`
        }[reason];
        return `${count(planned, "copy", "copies")} for ${crafters} accounts. ${why}`;
    }

    function getGemsNote({balance, missing, spare}: PlanAccount): string {
        if (!balance) {
            return "Gems not known yet. Open this page with this account once.";
        }
        const left = missing! > 0 ? `${count(missing!, "sack")} short` : spare! > 0 ? `${count(spare!, "sack")} to spare` : "enough for this plan";
        return `${balance.tradable.toLocaleString("en-US")} tradable gems, ${left}.`;
    }

    /** What's still missing after the sacks that another account can spare */
    function getMissing({steamId, missing}: PlanAccount): number {
        return (missing ?? 0) - moves.filter(({to}) => to === steamId).reduce((sum, {sacks}) => sum + sacks, 0);
    }

    const isLineStale = ({row, isListed}: PlanLine) => isStale(row, isListed ? "listProfit" : "profit");

    /** For a total of several, the ages of all of them aren't in view */
    function getTotalAge(lines: PlanLine[], isListed: boolean): string {
        const counted = lines.filter(line => line.isListed === isListed);
        const getAge = (what: string, times: Array<number|null>) => {
            const known = times.map(time => time ?? now);
            const oldest = Math.min(...known);
            return counted.length > 1 && isOld(oldest, now) ? `${what} loaded ${formatAgeRange(oldest, Math.max(...known), now)}` : "";
        };
        return (isListed ? [
            getAge("Sales", counted.map(({row}) => row.salesAt)),
            getAge("Prices", counted.filter(({row, price}) => price === row.listing).map(({row}) => row.listingAt))
        ] : [getAge("Bids", counted.map(({row}) => row.bidAt))]).filter(Boolean).join(". ");
    }

    function formatSacks(sacks: number, price: number): string {
        return new Price(sacks * price / 100, currency).toString();
    }
</script>


{#snippet total(text: string, lines: PlanLine[], isListed: boolean)}
    {@const age = getTotalAge(lines, isListed)}
    <div class="amount" class:stale={lines.some(line => line.isListed === isListed && isLineStale(line))}>{text}</div>
    {#if age}
        <div class="note">{age}</div>
    {/if}
{/snippet}

{#snippet game(line: PlanLine, isOwn: boolean)}
    {@const {row, isListed, bought, price, profit, skipped} = line}
    <li>
        {#if isOwn}
            <button type="button" class="pick" title="Select this game in the form above" onclick={() => pick(row)}>{row.name}</button>
        {:else}
            <span>{row.name}</span>
        {/if}
        <span class="amount" class:stale={isLineStale(line)}>{formatProfit(profit, currency)}</span>
        <span class="links">
            <a class="market btn_grey_grey btn_small_thin" href={getMarketUrl(row.appid, row.hash, false)}
               target="_blank" rel="noopener" aria-label="Market page of {row.name}'s booster pack"><span>Market</span></a>
            <a class="market btn_grey_grey btn_small_thin" href={getBadgeUrl(row.appid)}
               target="_blank" rel="noopener" aria-label="Badge page of {row.name}"><span>Badge</span></a>
        </span>
        <div class="notes">
            <div class="note">
                {row.gems.toLocaleString("en-US")} gems{bought > 0 ? `, ${bought.toLocaleString("en-US")} bought` : ""}, {isListed ? "if listed at" : "to a bid of"} {formatPackPrice(price / 100, currency)}
            </div>
            {#if !isListed && row.bidAt !== null && isOld(row.bidAt, now)}
                <div class="note">Bid loaded {formatAge(row.bidAt, now)}</div>
            {:else if isListed && row.salesAt !== null && isOld(row.salesAt, now)}
                <div class="note">Sales loaded {formatAge(row.salesAt, now)}</div>
            {/if}
            {#if isListed && price === row.listing && row.listingAt !== null && isOld(row.listingAt, now)}
                <div class="note">Price loaded {formatAge(row.listingAt, now)}</div>
            {/if}
            {#if skipped}
                <div class="note">{getSkipNote(skipped)}</div>
            {/if}
        </div>
    </li>
{/snippet}

<section class="plan" aria-labelledby="as-craft-plan">
    <h4 id="as-craft-plan">Packs to craft today</h4>
    {#if isEmpty}
        <p class="note">{leftOut.length > 0 || slow > 0 ? "No other profit found yet." : "No profit found yet."}{step ? ` Load ${step} next.` : ""}</p>
    {:else if basis === "held"}
        <p class="note">Profit is over what the gems would sell for.</p>
    {/if}
    {#if ready.length > 0}
        <p class="ready">
            Can be crafted again: {joinSome(ready)}.
        </p>
    {/if}
    {#if leftOut.length > 0}
        <p class="left-out">You already have a month of copies for sale: {joinSome(leftOut)}.</p>
    {/if}
    {#if slow > 0}
        <p class="slow">Left out {count(slow, "pack")} with a profit if listed. {slow === 1 ? "It sells" : "They sell"} less than once a week.</p>
    {/if}
    <div class="accounts">
        {#each plan as account, i (account.steamId)}
            {#if !shown || account.steamId === shown}
            {@const {steamId, lines, gems, bidProfit, listProfit} = account}
            <div class="crafter" data-account={steamId}>
                <h5>{getLabel(steamId)}{i === 0 ? " (signed in)" : ""}</h5>
                <div>{count(lines.length, "pack")}{lines.length > 0 ? `, ${count(gems, "gem")}` : ""}</div>
                {#if lines.some(({isListed}) => !isListed)}
                    {@render total(`${formatProfit(bidProfit, currency)} from the saved bids`, lines, false)}
                {/if}
                {#if lines.some(({isListed}) => isListed)}
                    {@render total(`${formatProfit(listProfit, currency)} if listed`, lines, true)}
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
            {/if}
        {/each}
    </div>
    {#each moves.filter(({from, to}) => !shown || from === shown || to === shown) as {from, to, sacks} (from + to)}
        <p class="sacks">
            {getLabel(from)} can trade {count(sacks, "sack")} of gems to {getLabel(to)}.
            {sackPrice !== null ? `Buying ${sacks === 1 ? "it" : "them"} costs ${formatSacks(sacks, sackPrice)}${basis === "bid" ? ` ${sackSource}` : ""}.` : ""}
        </p>
        {#if from === accounts[0]!.steamId}
            <button type="button" class="btn_grey_grey btn_medium send" onclick={() => GemTransfers.open({from, to, kind: "value", amount: sacks * 1000})}>
                <span>Fill in trade offer</span>
            </button>
        {/if}
    {/each}
    {#each plan.filter(account => getMissing(account) > 0 && (!shown || account.steamId === shown)) as account (account.steamId)}
        {@const sacks = getMissing(account)}
        <p class="sacks">
            {getLabel(account.steamId)} {moves.some(({to}) => to === account.steamId) ? "still needs" : "needs"} {count(sacks, "more sack")} of gems{sackPrice !== null ? `, ${formatSacks(sacks, sackPrice)} ${sackSource}` : ""}.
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
        display: grid;
        grid-template-columns: 1fr auto auto;
        align-items: center;
        gap: 0 12px;
        padding: 6px 0;
        border-top: 1px solid #32363f;
    }

    .notes {
        grid-column: 1 / -1;
    }

    .links {
        display: flex;
        gap: 6px;
    }

    /* Beside two buttons there's no room for a long name */
    @media (max-width: 700px) {
        li {
            grid-template-columns: 1fr auto;
        }

        .notes {
            grid-column: 1;
        }

        .links {
            order: 1;
            align-self: start;
        }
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

    .amount.stale {
        color: #acb2b8;
    }

    li > :first-child {
        min-width: 0;
        overflow-wrap: anywhere;
    }
</style>
