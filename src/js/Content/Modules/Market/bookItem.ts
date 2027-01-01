export interface BookItem {
    appid: number,
    marketHash: string,
    currency: string,
    newerThan?: number // an answer from then or before can't tell, even when it's less than an hour old
}

export function getBookKey({appid, marketHash}: Pick<BookItem, "appid"|"marketHash">): string {
    return `${appid}/${marketHash}`;
}
