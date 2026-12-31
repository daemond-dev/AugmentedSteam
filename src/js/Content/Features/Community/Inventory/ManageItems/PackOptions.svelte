<script lang="ts">
    import type {OwnedPack, PackOption} from "@Content/Features/Community/Inventory/ManageItems/packValues";
    import {formatAge, isOld} from "@Content/Modules/Market/age";
    import {formatPackPrice} from "@Content/Modules/Market/packPrice";
    import {MinSales} from "@Content/Modules/Market/SoldCounts";

    interface Props {
        pack: OwnedPack,
        now: number
    }

    let { pack, now }: Props = $props();

    interface Option {
        key: PackOption,
        title: string,
        value: string, // what's received, or why that isn't known
        isKnown: boolean,
        notes: string[]
    }

    const format = (amount: number) => formatPackPrice(amount / 100);
    const count = (n: number) => n.toLocaleString("en-US");
    const getAge = (what: string, loadedAt: number|null) => loadedAt !== null && isOld(loadedAt, now) ? `${what} loaded ${formatAge(loadedAt, now)}.` : "";

    function getBid({bid}: OwnedPack): Omit<Option, "key"|"title"> {
        if (!bid) {
            return {value: bid === null ? "Nobody is bidding" : "Not loaded", isKnown: false, notes: []};
        }
        const {price, received, wanted, atPrice, isOwn, loadedAt} = bid;
        return {
            value: format(received),
            isKnown: true,
            notes: [
                `The bid is ${format(price)}${wanted === null ? "" : `, ${count(wanted)} wanted`}.`,
                atPrice !== null && atPrice < pack.copies ? `Only ${count(atPrice)} wanted at that price.` : "",
                isOwn ? "It may be your own buy order." : "",
                getAge("Bid", loadedAt)
            ]
        };
    }

    function getListing({listing, listReceived, listLimit, soldLong, usual}: OwnedPack): Omit<Option, "key"|"title"> {
        const received = listReceived ?? listLimit;
        const sales = soldLong === null ? "Past sales aren't loaded."
            : soldLong < MinSales ? `${soldLong === 0 ? "None" : `Only ${soldLong}`} sold in 90 days.`
            : usual === null ? "The currency of the sales isn't known."
            : `People usually pay ${format(usual)}. ${count(soldLong)} sold in 90 days.`;
        return {
            value: received === null
                ? listing === undefined ? "Not loaded" : "Not known"
                : `${listReceived === null ? "Up to " : ""}${format(received)}`,
            isKnown: received !== null,
            notes: [
                listing ? `The lowest listing is ${format(listing.price)}${listing.forSale === null ? "" : `, ${count(listing.forSale)} for sale`}.`
                    : listing === null ? "Nobody is selling one." : "",
                listing === undefined && soldLong === null ? "" : sales,
                getAge("Price", listing?.loadedAt ?? null)
            ]
        };
    }

    function getOpen({open, checkable, isFromHighCard}: OwnedPack): Omit<Option, "key"|"title"> {
        if (!open) {
            return {value: open === null ? "None of the cards are for sale" : "Not loaded", isKnown: false, notes: []};
        }
        const {received, typical, listed, setSize, thin, loadedAt} = open;
        return {
            value: format(received),
            isKnown: true,
            notes: [
                "For 3 average cards at their lowest listings. A pack can bring more or less.",
                isFromHighCard ? `An expensive card raises the average. 3 cards of the middle price bring ${format(typical)}.` : "",
                checkable.length > 0 ? `${count(checkable.length)} ${checkable.length === 1 ? "card needs its" : "cards need their"} past sales to say what people pay.` : "",
                setSize !== null && listed < setSize ? `Only ${listed} of ${setSize} cards are for sale.` : "",
                thin > 0 ? `${thin} of ${listed} cards have 2 or fewer for sale.` : "",
                getAge("Cards", loadedAt)
            ]
        };
    }

    const options: Option[] = $derived([
        {key: "bid", title: "Sell to the highest bid", ...getBid(pack)},
        {key: "list", title: "Put up for sale", ...getListing(pack)},
        {key: "open", title: "Open it and sell the cards", ...getOpen(pack)}
    ]);
</script>


<ul>
    {#each options as {key, title, value, isKnown, notes} (key)}
        <li class:best={pack.best === key}>
            <span class="title">{title}</span>
            <span class={isKnown ? "value" : "note"}>{value}</span>
            {#if pack.best === key}<span class="most">Brings the most{key === "open" ? " on average" : ""}</span>{/if}
            {#each notes.filter(Boolean) as note}
                <span class="note">{note}</span>
            {/each}
        </li>
    {/each}
</ul>


<style>
    ul {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(210px, 100%), 1fr));
        gap: 8px;
        margin: 0;
        padding: 0;
        list-style: none;
    }

    li {
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
        padding: 8px 10px;
        border-left: 3px solid var(--line, #32363f);
        overflow-wrap: anywhere;
    }

    .best {
        border-color: var(--good, #a4d007);
    }

    .value {
        color: var(--text, #ffffff);
        font-size: 1.1em;
        font-weight: 500;
    }

    .most {
        color: var(--good, #a4d007);
    }

    .note {
        color: var(--quiet, #acb2b8);
        font-size: 0.9em;
    }
</style>
