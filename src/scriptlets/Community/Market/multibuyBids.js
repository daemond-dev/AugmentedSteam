/*
 * Steam's page buys right away: it cancels every order that isn't filled within 5 seconds. Bids have to stay, so this
 * replaces the part that waits. Placing the orders, the address and the confirmation on the phone are all still Steam's.
 */
(function() {
    const {prices, type, age, placed} = JSON.parse(document.currentScript.dataset.params);

    function addNote(html) {
        const table = document.querySelector(".market_multi_table") ?? document.querySelector("#multibuy_ctn");
        const note = document.createElement("div");
        note.className = "as-multibuy-note";
        note.innerHTML = html;
        table?.before(note);
        return note;
    }

    function setStatus(nameId, type, text) {
        const cell = document.querySelector(`#buy_${nameId}_status`)?.parentElement;
        if (!cell) {
            return;
        }
        let node = cell.querySelector(".as-multibuy-status");
        if (!node) {
            node = document.createElement("div");
            node.className = "as-multibuy-status";
            node.setAttribute("role", "status");
            cell.append(node);
        }
        node.dataset.type = type;
        node.textContent = text;
    }

    function start() {
        const names = window.g_rgMarketHashNames;
        const ids = window.g_rgItemNameIds;
        const functions = ["UpdateOrderTotal", "CheckIfAllPollingComplete", "PurchaseError", "PurchaseWarning", "v_currencyformat", "GetCurrencyCode", "GetPriceValueAsInt"];
        const poll = window.CBuyOrder?.prototype.Poll;
        if (!names || !ids || typeof poll !== "function" || !window.g_rgWalletInfo || functions.some(name => typeof window[name] !== "function")) {
            // Without all of it the bids would be cancelled again, so the prices stay as Steam filled them in
            addNote("Couldn't fill in the bids. The prices below are the lowest listings. To bid, press <b>Bid Lowest</b> on each card's market page.");
            return;
        }

        window.CBuyOrder.prototype.Poll = function() {
            // Once, a seller could have asked for less in the meantime
            if (!this.asIsChecked) {
                this.asIsChecked = true;
                document.querySelector(`#buy_${this.m_llNameId}_status`)?.parentElement.querySelector(".as-multibuy-status")?.remove();
                poll.call(this);
                return;
            }
            if (this.m_bPollComplete) {
                return;
            }
            this.m_bPollComplete = true;
            document.querySelectorAll(`#buy_${this.m_llNameId}_status .market_multi_throbber`).forEach(node => node.style.display = "none");
            document.querySelector(`#buy_${this.m_llNameId}_qty`).value = 0; // so the same bid isn't placed twice
            setStatus(this.m_llNameId, "placed", "Bid placed");
            window.UpdateOrderTotal();
            window.CheckIfAllPollingComplete();
        };

        // Steam only shows the reason when the mouse is over an icon
        for (const name of ["PurchaseError", "PurchaseWarning"]) {
            const show = window[name];
            window[name] = function(nameId, message) {
                show(nameId, message);
                setStatus(nameId, "error", message);
            };
        }

        const checkAll = window.CheckIfAllPollingComplete;
        window.CheckIfAllPollingComplete = function() {
            for (const order of window.g_rgOrders ?? []) {
                const status = document.querySelector(`#buy_${order?.m_llNameId}_status`)?.parentElement.querySelector(".as-multibuy-status");
                if (order?.asIsChecked && order.m_bPollComplete && !status) { // filled at once
                    const quantity = document.querySelector(`#buy_${order.m_llNameId}_qty`);
                    const bought = Number(quantity.value); // Steam's code took off what's still open
                    const isPart = bought > 0 && bought < Number(order.m_nQuantity);
                    quantity.value = 0;
                    setStatus(order.m_llNameId, "placed", isPart ? `Bought ${bought} of ${order.m_nQuantity}` : "Bought");
                }
            }
            window.UpdateOrderTotal();
            checkAll();
        };

        // Steam offers to add funds when all of it costs more than the balance. That's for buying, each bid only has to be
        // within the balance by itself. Steam says so in the row when an order is over its limit for all of them.
        const updateTotal = window.UpdateOrderTotal;
        window.UpdateOrderTotal = function() {
            const result = updateTotal();
            const purchase = document.querySelector("#market_multibuy_purchase");
            const funds = document.querySelector("#market_multibuy_addfunds");
            const amounts = ids.map(id => window.GetPriceValueAsInt(document.querySelector(`#buy_${id}_price`)?.value ?? "")
                * Number(document.querySelector(`#buy_${id}_qty`)?.value));
            const balance = Number(window.g_rgWalletInfo.wallet_balance);
            if (result && purchase && funds && amounts.some(amount => amount > 0) && amounts.every(amount => amount <= balance)) {
                purchase.style.display = "";
                funds.style.display = "none";
                document.querySelector("#market_multi_accept_ssa_container")?.style.removeProperty("display");
            }
            return result;
        };

        const currency = window.GetCurrencyCode(window.g_rgWalletInfo.wallet_currency);
        for (let i = 0; i < ids.length; i++) {
            const price = document.querySelector(`#buy_${ids[i]}_price`);
            const quantity = document.querySelector(`#buy_${ids[i]}_qty`);
            if (!price || !quantity || !(Number(quantity.value) > 0)) {
                continue;
            }
            if (placed.includes(names[i])) {
                quantity.value = 0;
                setStatus(ids[i], "note", "Already ordered");
                continue;
            }
            const bid = prices[names[i]];
            if (!bid) {
                quantity.value = 0;
                setStatus(ids[i], "note", "No saved bid. Press the bid button on the badge page again.");
                continue;
            }
            // Someone could be selling it for less by now
            const listing = window.GetPriceValueAsInt(price.value);
            price.value = window.v_currencyformat(listing > 0 ? Math.min(bid.price, listing) : bid.price, currency);
            if (bid.note) {
                setStatus(ids[i], "note", bid.note);
            }
        }

        const terms = document.querySelector("#market_multi_accept_ssa");
        if (terms) {
            terms.checked = true;
        }
        window.UpdateOrderTotal();

        addNote(`${type === "smart" ? "Smart bids" : type === "above" ? "Just above the highest bids" : "The same as the highest bids"}, loaded ${age}. <a href="https://steamcommunity.com/market/buyorders">Buy orders</a>`);
    }

    // After Steam's own code
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", () => setTimeout(start));
    } else {
        setTimeout(start);
    }
}());
