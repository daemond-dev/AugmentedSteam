const CardSuffix = / \((?:Trading Card|Foil|Foil Trading Card)\)$/;

/** What Steam adds to the name of some cards, empty for the others. Market hashes are always in English. */
export function getCardSuffix(marketHash: string): string {
    return marketHash.match(CardSuffix)?.[0] ?? "";
}

/** Anything else in parentheses is part of the card's own name */
export function withoutCardSuffix(marketHash: string): string {
    return marketHash.replace(CardSuffix, "");
}
