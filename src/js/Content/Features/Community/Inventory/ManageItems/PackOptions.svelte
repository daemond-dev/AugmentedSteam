<script lang="ts">
    import {getOneCardNote} from "@Content/Features/Community/BoosterCreator/cardAverage";
    import type {OwnedPack, PackOption} from "@Content/Features/Community/Inventory/ManageItems/packValues";
    import Price from "@Content/Modules/Currency/Price";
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
    const getAge = (what: string, loadedAt: number|null) => loadedAt !== null && isOld(loadedAt, now) ? `${what} from ${formatAge(loadedAt, now)}` : "";

    function getBid({bid, loadedAt}: OwnedPack): Omit<Option, "key"|"title"> {
        if (!bid) {
            return {value: bid === null ? "Nobody is bidding" : "Not loaded", isKnown: false, notes: [getAge("Bid", loadedAt.bid)]};
        }
        const {price, received, wanted, atPrice, next, isOwn} = bid;
        return {
            value: format(received),
            isKnown: true,
            notes: [
                `Bid ${format(price)}${wanted === null ? "" : `, ${count(wanted)} wanted`}`,
                atPrice !== null && atPrice < pack.copies ? `Only ${count(atPrice)} wanted at that price${next === null ? "" : `, the next bid is ${format(next)}`}` : "",
                isOwn ? "May be your own buy order" : "",
                getAge("Bid", loadedAt.bid)
            ]
        };
    }

    function getListing({listing, listReceived, listLimit, soldLong, usual, loadedAt}: OwnedPack): Omit<Option, "key"|"title"> {
        const received = listReceived ?? listLimit;
        const sales = soldLong === null ? ""
            : soldLong < MinSales ? `${soldLong === 0 ? "None" : `Only ${soldLong}`} sold in 90 days`
            : usual === null ? "Couldn't read the sale prices"
            : `Usually sells for ${format(usual)}, ${count(soldLong)} sold in 90 days`;
        return {
            value: received === null
                ? listing === undefined ? "Not loaded" : "Not known"
                : `${listReceived === null ? "Up to " : ""}${format(received)}`,
            isKnown: received !== null,
            notes: [
                listing ? `Lowest listing ${format(listing.price)}${listing.forSale === null ? "" : `, ${count(listing.forSale)} for sale`}`
                    : listing === null ? "Nobody is selling one" : "",
                sales,
                getAge("Price", loadedAt.listing),
                getAge("Sales", loadedAt.sales)
            ]
        };
    }

    function getOpen({open, checkable, loadedAt}: OwnedPack): Omit<Option, "key"|"title"> {
        if (!open) {
            return {value: open === null ? "None of the cards are for sale" : "Not loaded", isKnown: false, notes: [getAge("Cards", loadedAt.cards)]};
        }
        const {received, oneCard, listed, setSize, thin} = open;
        return {
            value: format(received),
            isKnown: true,
            notes: [
                oneCard ? getOneCardNote(oneCard, setSize ?? listed, amount => new Price(amount / 100).toString()) : "",
                oneCard ? `${format(oneCard.received)} on average with that card` : "",
                checkable.length > 0 ? `Past sales of ${count(checkable.length)} ${checkable.length === 1 ? "card" : "cards"} not loaded` : "",
                setSize !== null && listed < setSize ? `Only ${listed} of ${setSize} cards for sale` : "",
                thin > 0 ? `${thin} of ${listed} cards have 2 or fewer for sale` : "",
                getAge("Cards", loadedAt.cards),
                getAge("Card sales", loadedAt.cardSales)
            ]
        };
    }

    const options: Option[] = $derived([
        {key: "bid", title: "Sell to highest bid", ...getBid(pack)},
        {key: "list", title: "Put up for sale", ...getListing(pack)},
        {key: "open", title: "Open and sell cards", ...getOpen(pack)}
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
