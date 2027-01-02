import {StaleAges} from "@Content/Modules/Market/age";
import LocalStorage from "@Core/Storage/LocalStorage";

const HistoryDays = 90;

/** How long a number about an item stays good, from the sales a day. Null when nothing says how often it sells. */
export function getSpeedAge(salesPerDay: number|null): number {
    if (salesPerDay === null) {
        return StaleAges.daily;
    }
    return salesPerDay >= 2 ? StaleAges.busy
        : salesPerDay >= 0.5 ? StaleAges.daily
        : salesPerDay >= 1 / 12 ? StaleAges.weekly
        : StaleAges.slow;
}

const read = () => Promise.all([LocalStorage.get("sales_history"), LocalStorage.get("sold_counts")]);
let reading: ReturnType<typeof read>|null = null;

/** They're long, and one list asks for them several times at once. Nothing may change what this returns. */
function readSales(): ReturnType<typeof read> {
    return reading ??= read().finally(() => reading = null);
}

/** Sales a day, null when nothing says how often the item sells */
export type GetSalesRate = (marketHash: string) => number|null;

/**
 * For every item of a game, from sales that were loaded for something else. Sends nothing.
 * How often an item sells changes slowly, so old sales are as good as new ones here.
 */
export async function getSalesRates(appid: number): Promise<GetSalesRate> {
    const [histories, counts] = await readSales();
    return marketHash => {
        const key = `${appid}/${marketHash}`;
        const history = histories?.[key];
        // One day without a sale says little
        return history ? history.longCount / HistoryDays : counts?.[key]?.data || null;
    };
}

export type GetStaleAge = (marketHash: string) => number;

export async function getStaleAges(appid: number): Promise<GetStaleAge> {
    const getRate = await getSalesRates(appid);
    return marketHash => getSpeedAge(getRate(marketHash));
}
