import WalletFees from "@Content/Modules/Market/WalletFees";

// What Steam uses unless a game sets its own fee, which market pages don't mention
export const SteamFee = 0.05;
export const PublisherFee = 0.10;

function getFee(amount: number, percent: number): number {
    const {minimum, step} = WalletFees;
    const fee = Math.floor(amount * percent);
    return fee <= minimum ? minimum : Math.max(step, Math.floor(fee / step + 0.5) * step);
}

/**
 * What the seller gets when a buyer pays this much, both in hundredths.
 * Same results as Steam's sell dialog when the lowest fee of the currency is known.
 */
export default function getReceivedAmount(paid: number): number {
    const getPaid = (received: number) => received + getFee(received, SteamFee) + getFee(received, PublisherFee);

    const {minimum, step} = WalletFees;

    let received = Math.max(minimum, (Math.ceil(paid / (1 + SteamFee + PublisherFee) / step) + 1) * step);
    while (received > minimum && getPaid(received) > paid) {
        received = Math.max(minimum, received - step);
    }
    return received;
}
