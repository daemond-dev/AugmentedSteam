import Feature from "@Content/Modules/Context/Feature";
import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";
import Price from "@Content/Modules/Currency/Price";
import getReceivedAmount, {PublisherFee, SteamFee} from "@Content/Modules/Market/getReceivedAmount";
import {formatPerCard} from "@Content/Modules/Market/packPrice";
import SelectorMap from "@Content/SelectorMap";
import CMarket, {MarketPage} from "@Content/Features/Community/Market/CMarket";
import Settings from "@Core/Storage/Settings.svelte";

const ColumnClass = "as-you-receive";

/** Adds the price without fees to the tables with sell listings and buy orders */
export default class FReceivedPrices extends Feature<CMarket> {

    readonly #observers: Map<HTMLTableElement, MutationObserver> = new Map();

    override async isEnabled(): Promise<boolean> {
        return Settings.misc_community;
    }

    override async apply(): Promise<void> {
        if (CurrencyManager.getCurrencyInfo(CurrencyManager.storeCurrency).format.places === 0) {
            this.message("Fees aren't known for currencies without decimals");
            return;
        }
        this.context.onPageUpdate.subscribe(() => this.#onPageUpdate(), true);
    }

    #onPageUpdate(): void {
        for (const [table, observer] of this.#observers) {
            if (!table.isConnected) {
                observer.disconnect();
                this.#observers.delete(table);
            }
        }

        if (this.context.currentPage !== MarketPage.Listing) {
            return;
        }

        const {buyColumn, sellColumn} = SelectorMap.market.listing;
        for (const column of [buyColumn, sellColumn]) {
            const table = document.querySelector<HTMLElement>(column)?.querySelector("table");
            if (table && this.#observers.has(table)) {
                this.#update(table); // it can be for another item now
            } else if (table) {
                // Steam changes the text of existing cells when prices are updated
                const observer = new MutationObserver(() => this.#update(table));
                observer.observe(table, {childList: true, characterData: true, subtree: true});
                this.#observers.set(table, observer);
                this.#update(table);
            }
        }
    }

    #update(table: HTMLTableElement): void {
        for (const row of table.rows) {
            const priceCell = row.cells[0];
            if (!priceCell) {
                continue;
            }

            const isHeader = priceCell.tagName === "TH";
            let cell = row.querySelector<HTMLElement>(`:scope > .${ColumnClass}`);
            if (!cell) {
                cell = priceCell.cloneNode(true) as HTMLElement;
                cell.classList.add(ColumnClass);
                if (isHeader) {
                    cell.title = `What the seller gets after Steam's ${SteamFee * 100}% fee and the game's ${PublisherFee * 100}% fee.`;
                }
                priceCell.after(cell);
            }

            const text = isHeader ? "You receive" : this.#getReceived(priceCell.textContent ?? "");
            const label = cell.querySelector("span") ?? cell;
            if (label.textContent !== text) { // would call the observer again
                label.textContent = text;
            }
        }
    }

    /**
     * The last row is something like "$0.17 or more", in the user's language.
     * Only the number is replaced, Steam doesn't always put the symbol where the extension does.
     */
    #getReceived(text: string): string {
        const {symbol, format} = CurrencyManager.getCurrencyInfo(CurrencyManager.storeCurrency);
        const number = text.match(/\d(?:[\d.,\s'-]*[\d-])?/)?.[0];
        if (!number || !((symbol && text.includes(symbol)) || text.includes(format.symbolFormat.trim()))) {
            return "";
        }

        const price = Price.parseFromString(number);
        // The separators could be different from what's expected. Whole prices can end in "--"
        const getDigits = (value: string) => value.replaceAll("-", "0").replace(/\D/g, "");
        if (!price || getDigits(price.formattedValue()) !== getDigits(number)) {
            return "";
        }

        const received = getReceivedAmount(Math.round(price.value * 100)) / 100;
        const result = text.replace(number, () => new Price(received).formattedValue());
        // The name in the address is always in English, and known before the item's type
        const isBooster = this.context.appid === 753 && decodeURIComponent(this.context.marketHash).endsWith(" Booster Pack");
        return isBooster ? `${result} · ${formatPerCard(received)}` : result;
    }
}
