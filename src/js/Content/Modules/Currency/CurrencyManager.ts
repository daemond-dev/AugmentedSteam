import HTMLParser from "@Core/Html/HtmlParser";
import type {TCurrency} from "@Core/Currencies";
import Currencies from "@Core/Currencies";
import Settings from "@Core/Storage/Settings.svelte";
import AugmentedSteamApiFacade from "@Content/Facades/AugmentedSteamApiFacade";
import SteamStoreApiFacade from "@Content/Facades/SteamStoreApiFacade";
import MarketPageData from "@Content/Modules/Market/MarketPageData";
import WalletFees from "@Content/Modules/Market/WalletFees";
import LocalStorage from "@Core/Storage/LocalStorage";
import TimeUtils from "@Core/Utils/TimeUtils";

const WalletCurrencyMaxAge = 30 * 86400; // renewed on every market and inventory page

export default class CurrencyManager {

    private static promise: Promise<void>;
    private static _rates: Record<string, Record<string, number>>;

    private static readonly _defaultCurrency: string = "USD";
    private static storeCurrencyCode: string;
    private static customCurrencyCode: string;

    static get storeCurrency(): string {
        return this.storeCurrencyCode;
    }

    static get customCurrency(): string {
        return this.customCurrencyCode;
    }

    static getRate(from: string, to: string): number|null {
        if (from === to) {
            return 1;
        }
        return this._rates?.[from]?.[to] ?? null;
    }

    static getCurrencyInfo(code: string): TCurrency {
        for (let currency of Currencies) {
            if (currency.abbr === code) {
                return currency;
            }
        }
        throw new Error("Unknown currency");
    }

    static currencyIdToCode(id: number): string {
        for (let currency of Currencies) {
            if (currency.id  === id) {
                return currency.abbr;
            }
        }
        throw new Error("Unknown currency");
    }

    private static _getCurrencyCodeFromDom(): string|null {
        const currencyNode = document.querySelector("meta[itemprop=priceCurrency][content]");
        if (currencyNode) {
            return currencyNode.getAttribute("content");
        }
        return null
    }

    private static _getCurrencyCodeFromWallet(): string|null {
        const walletInfo = HTMLParser.getObjectVariable("g_rgWalletInfo");
        if (walletInfo && walletInfo.wallet_currency) {
            return this.currencyIdToCode(walletInfo.wallet_currency);
        }
        return null;
    }

    private static async _saveWalletFees(code: string): Promise<void> {
        try {
            const walletInfo = HTMLParser.getObjectVariable("g_rgWalletInfo");
            await WalletFees.save(code, walletInfo?.wallet_market_minimum, walletInfo?.wallet_currency_increment);
        } catch (err) {
            console.error(err);
        }
    }

    /** The new market pages don't have the wallet's variables */
    private static async _getCurrencyCodeFromMarket(): Promise<string|null> {
        if (window.location.hostname !== "steamcommunity.com" || !/^\/market(\/|$)/.test(window.location.pathname)) {
            return null;
        }

        try {
            const currency = await MarketPageData.getCurrency();
            if (!currency) {
                return null;
            }
            const code = this.currencyIdToCode(currency.id);
            if (currency.isWallet) {
                await this._saveWalletCurrency(code);
            }
            return code;
        } catch (err) {
            console.error(err);
            return null;
        }
    }

    /** Pages without a currency use the saved one. Without it, it's guessed from pages that can follow the user's location */
    private static async _saveWalletCurrency(code: string): Promise<void> {
        try {
            await LocalStorage.set("currency", {data: code, expiry: TimeUtils.now() + WalletCurrencyMaxAge});
            await LocalStorage.set("wallet_currency", code);
        } catch (err) {
            console.error(err);
        }
    }

    private static async _getStoreCurrency(): Promise<string> {
        const walletCurrency = this._getCurrencyCodeFromWallet();
        if (walletCurrency && document.querySelector("#global_actions > a.user_avatar")) { // signed in
            await this._saveWalletCurrency(walletCurrency);
            await this._saveWalletFees(walletCurrency);
        }

        const currency = this._getCurrencyCodeFromDom() ?? walletCurrency ?? await this._getCurrencyCodeFromMarket();
        if (currency) {
            return currency;
        }

        try {
            return await SteamStoreApiFacade.getCurrency();
        } catch (err) {
            console.error(err);
        }
        return "USD"; // fallback
    }

    private static async _loadCurrency(): Promise<void> {
        const currencySetting = Settings.override_price;
        this.storeCurrencyCode = await this._getStoreCurrency();
        await WalletFees.load(this.storeCurrencyCode);
        this.customCurrencyCode = (currencySetting === "auto")
            ? this.storeCurrencyCode
            : currencySetting;
    }

    private static async _loadRates(): Promise<void> {
        const toCurrencies = [this.storeCurrencyCode];
        if (this.customCurrencyCode !== this.storeCurrencyCode) {
            toCurrencies.push(this.customCurrencyCode);
        }
        this._rates = await AugmentedSteamApiFacade.getRates(toCurrencies);
    }

    static init(): Promise<void> {
        if (!this.promise) {
            this.promise = (async () => {
                try {
                    await this._loadCurrency();
                    await this._loadRates();
                } catch (err) {
                    console.error("Failed to initialize Currency");
                    console.error(err);
                }
            })();
        }

        return this.promise;
    }
}
