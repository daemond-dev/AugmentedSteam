import LocalStorage from "@Core/Storage/LocalStorage";

/**
 * The lowest fee and the steps of prices in the user's currency, in hundredths. Steam takes two fees of at least the
 * lowest one. Only some pages have these, so they're saved. Until then they're the ones of most currencies.
 */
export default class WalletFees {

    static minimum: number = 1;
    static step: number = 1;

    /** The market doesn't allow less */
    static get lowestPrice(): number {
        return 3 * this.minimum;
    }

    static set(minimum: unknown, step: unknown): void {
        this.minimum = Number(minimum) || 1;
        this.step = Number(step) || 1;
    }

    static async save(currency: string, minimum: unknown, step: unknown): Promise<void> {
        await LocalStorage.set("wallet_fees", {currency, minimum: Number(minimum) || 1, step: Number(step) || 1});
    }

    static async load(currency: string): Promise<void> {
        const saved = await LocalStorage.get("wallet_fees");
        const isSame = saved?.currency === currency;
        this.set(isSame && saved.minimum, isSame && saved.step);
    }
}
