import type CTradeOffer from "@Content/Features/Community/TradeOffer/CTradeOffer";
import Feature from "@Content/Modules/Context/Feature";
import ItemChanges from "@Content/Modules/Market/ItemChanges";
import OwnAccounts from "@Content/Modules/Market/OwnAccounts";

/** Remembers that the items of this account changed, and those of the other one when it's the user's too. tradeInventory.js sees it. */
export default class FAcceptedOffer extends Feature<CTradeOffer> {

    override async isEnabled(): Promise<boolean> {
        return true;
    }

    override async apply(): Promise<void> {
        document.addEventListener("as_trade_accepted", e => {
            const {steamId, partner} = JSON.parse((e as CustomEvent<string>).detail) as {steamId: string, partner: string};
            OwnAccounts.getNames(steamId)
                .then(names => ItemChanges.add(...[steamId, partner].filter(id => names.has(id))))
                .catch(e => console.error(e));
        });
    }
}
