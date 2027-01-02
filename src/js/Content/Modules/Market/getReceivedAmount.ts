import WalletFees from "@Content/Modules/Market/WalletFees";

// What Steam uses unless a game sets its own fee, which market pages don't mention
export const SteamFee = 0.05;
export const PublisherFee = 0.10;

function toValidPrice(price: number): number {
    const {minimum, step} = WalletFees;
    return price <= minimum ? minimum : Math.max(step, Math.floor(price / step + 0.5) * step);
}

function getPaid(received: number): number {
    return toValidPrice(received)
        + toValidPrice(Math.floor(received * PublisherFee))
        + toValidPrice(Math.floor(received * SteamFee));
}

/**
 * What the seller gets when a buyer pays this much, both in hundredths. The same steps as in Steam's sell dialog,
 * GetItemPriceFromTotal. The results are right when the lowest fee of the currency is known.
 */
export default function getReceivedAmount(paid: number): number {
    const {minimum, step} = WalletFees;

    let received = toValidPrice(Math.min(Math.floor(paid / (1 + PublisherFee + SteamFee)), paid - 2 * minimum));
    for (let i = 0; i < 3; i++) {
        const total = getPaid(received);
        if (total === paid) {
            return received;
        }
        if (total > paid) {
            received -= step;
            break;
        }
        received += step;
    }
    return toValidPrice(received);
}

/** What the buyer pays when it's put up for sale at this price. Steam's fees leave out some prices, like $0.45, those become a lower one. */
export function getListedPrice(paid: number): number {
    return getPaid(getReceivedAmount(paid));
}
