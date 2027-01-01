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

export type GetStaleAge = (marketHash: string) => number;

/**
 * For every item of a game, from sales that were loaded for something else. Sends nothing.
 * How often an item sells changes slowly, so old sales are as good as new ones here.
 */
export async function getStaleAges(appid: number): Promise<GetStaleAge> {
    const [histories, counts] = await Promise.all([LocalStorage.get("sales_history"), LocalStorage.get("sold_counts")]);
    return marketHash => {
        const key = `${appid}/${marketHash}`;
        const history = histories?.[key];
        if (history) {
            return getSpeedAge(history.longCount / HistoryDays);
        }
        // One day without a sale says little
        return getSpeedAge(counts?.[key]?.data || null);
    };
}
