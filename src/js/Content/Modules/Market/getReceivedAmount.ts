// What Steam uses unless a game sets its own fee, which market pages don't mention
export const SteamFee = 0.05;
export const PublisherFee = 0.10;

function getFee(amount: number, percent: number): number {
    return Math.max(1, Math.floor(amount * percent));
}

/**
 * What the seller gets when a buyer pays this much, both in hundredths.
 * Same results as Steam's sell dialog for currencies with decimals, others have different minimum fees.
 */
export default function getReceivedAmount(paid: number): number {
    const getPaid = (received: number) => received + getFee(received, SteamFee) + getFee(received, PublisherFee);

    let received = Math.max(1, Math.ceil(paid / (1 + SteamFee + PublisherFee)) + 1);
    while (received > 1 && getPaid(received) > paid) {
        received--;
    }
    return received;
}
