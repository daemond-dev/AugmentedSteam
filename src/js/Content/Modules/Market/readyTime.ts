const Day = 24 * 60 * 60 * 1000;
const Slack = 10 * 60 * 1000; // Steam's clock and the user's aren't the same

const Months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * When a booster pack can be crafted again. Steam's page only has it as text, without a time zone and in the user's language:
 * "30 Dec @ 3:43pm", or "Dec 30 @ 3:43pm" in the US.
 * It's always within a day of the page. A time that isn't, like one in another time zone can be, is no use. Null for those
 * and for other languages.
 * @param at When the page was opened
 */
export default function parseReadyTime(text: string, at: number): number|null {
    const m = text.trim().match(/^(?:(\d{1,2}) ([A-Za-z]{3})|([A-Za-z]{3}) (\d{1,2}))(?:, (\d{4}))? @ (\d{1,2}):(\d{2})\s?([ap]m)$/i);
    if (!m) {
        return null;
    }
    const month = Months.indexOf(m[2] ?? m[3]!);
    const day = Number(m[1] ?? m[4]);
    const hour = Number(m[6]) % 12 + (m[8]!.toLowerCase() === "pm" ? 12 : 0);
    const thisYear = new Date(at).getFullYear();
    // On the last day of a year it can be one in the next
    for (const year of m[5] ? [Number(m[5])] : [thisYear, thisYear + 1]) {
        const time = new Date(year, month, day, hour, Number(m[7])).getTime();
        if (month >= 0 && time > at && time <= at + Day + Slack) {
            return time;
        }
    }
    return null;
}

/** For a pack without Steam's own text, it was crafted on the page that's open. "1 Jan, 3:43 PM" */
export function formatReadyTime(time: number): string {
    const date = new Date(time);
    return `${date.getDate()} ${Months[date.getMonth()]}, ${date.toLocaleTimeString("en-US", {hour: "numeric", minute: "2-digit"})}`;
}
