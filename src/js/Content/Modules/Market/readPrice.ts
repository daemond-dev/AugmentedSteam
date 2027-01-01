import CurrencyManager from "@Content/Modules/Currency/CurrencyManager";

export interface WrittenPrice {
    amount: number, // in hundredths
    number: string // the part of the text that's the number
}

/** A price in a text of a market page. Null when it isn't clearly one in the user's currency. */
export default function readPrice(text: string): WrittenPrice|null {
    const {symbol, format} = CurrencyManager.getCurrencyInfo(CurrencyManager.storeCurrency);
    const number = text.match(/\d(?:[\d.,\s'-]*[\d-])?/)?.[0];
    if (!number || !((symbol && text.includes(symbol)) || text.includes(format.symbolFormat.trim()))) {
        return null;
    }

    // Steam doesn't always separate the thousands the way the extension does, so only the last separator counts.
    // Whole prices can end in "--".
    const [, whole, decimals] = number.replaceAll("-", "0").match(/^(.*?)(?:[.,](\d{1,2}))?$/)!;
    // An order in a currency without decimals can still have two, Steam shows them then
    if (decimals ? decimals.length !== (format.places || 2) : /[.,]\d{1,2}[.,]?$/.test(whole!)) {
        return null;
    }
    const amount = Number(`${whole!.replace(/\D/g, "")}${(decimals ?? "").padEnd(2, "0")}`);
    return {amount, number};
}
