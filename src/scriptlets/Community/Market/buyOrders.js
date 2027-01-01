/*
 * Tells the extension about buy orders that Steam's own pages place, cancel or fill, and about the bids and lists they load again.
 * The prices of a search come along too. It only reads the replies.
 */
(function() {
    if (window.asBuyOrders) {
        return;
    }
    window.asBuyOrders = true;

    function send(detail) {
        document.dispatchEvent(new CustomEvent("as_buyOrder", {detail: JSON.stringify(detail)}));
    }

    function sendCreated(id, order, currency) {
        const quantity = Number(order.quantity);
        const total = Number(order.price_total);
        if (id && quantity > 0 && total > 0) {
            send({
                type: "created",
                id: String(id),
                appid: Number(order.appid),
                marketHash: order.market_hash_name,
                total,
                quantity,
                currency: Number(currency)
            });
        }
    }

    // The market itself
    async function read(url, body, response) {
        if (url.origin !== location.origin || url.pathname !== "/market/actions" || !response.ok) {
            return;
        }
        if (typeof body === "string") {
            const {m: method, mp: [value]} = JSON.parse(body);
            if (method === "CreateBuyOrder") {
                const {data} = await response.json();
                if (data?.eResult === 1) {
                    sendCreated(data.buy_orderid, value, value.eCurrency);
                }
            } else if (method === "CancelBuyOrder") {
                const {data} = await response.json();
                if (data === 1) {
                    send({type: "cancelled", id: String(value)});
                }
            }
        } else if (url.searchParams.get("q") === "QueryBuyOrderStatus") {
            const {data} = await response.json();
            if (data?.eResult === 1 && data.purchased) {
                send({
                    type: "bought",
                    id: String(JSON.parse(url.searchParams.get("qp"))[0]),
                    remaining: data.quantity_remaining === undefined ? null : Number(data.quantity_remaining),
                    bought: Math.max(Number(data.cPurchases) || 0, data.rgPurchasedItems?.length ?? 0, 1)
                });
            }
        }
    }

    // Steam's page asks for the bids again every few seconds. What came with the page would be up to 5 minutes old.
    async function readAgain(url, startedAt, response) {
        const query = url.searchParams.get("q");
        const isBook = url.pathname === "/market/orderbook" && query === "Load";
        const isList = url.pathname === "/market/actions" && query === "QueryMyBuyOrders";
        const isSearch = url.pathname === "/market/actions" && query === "Search";
        if (url.origin === location.origin && response.ok && (isBook || isList || isSearch)) {
            const params = JSON.parse(url.searchParams.get("qp"));
            const reply = await response.json();
            send({type: isBook ? "orderbook" : isList ? "list" : "search", params, reply, startedAt});
        }
    }

    const pageFetch = window.fetch;
    window.fetch = function(...args) {
        const startedAt = Date.now();
        const result = pageFetch.apply(this, args);
        result.then(async response => {
            const [request, settings] = args;
            const url = new URL(request?.url ?? request, location.href);
            if (url.pathname === "/market/actions" || url.pathname === "/market/orderbook") {
                const copy = response.clone();
                await readAgain(url, startedAt, response.clone());
                await read(url, settings?.body, copy);
            }
        }).catch(() => {}); // the page handles its own errors
        return result;
    };

    // The page to buy several items is an older one
    window.jQuery?.(document).ajaxSuccess((event, xhr, settings, data) => {
        const url = new URL(settings.url, location.href);
        const params = typeof settings.data === "string" ? new URLSearchParams(settings.data) : url.searchParams;
        const path = url.pathname.replace(/\/$/, "");
        const id = params.get("buy_orderid");
        if (path === "/market/createbuyorder" && data?.success === 1) {
            sendCreated(data.buy_orderid, Object.fromEntries(params), params.get("currency"));
        } else if (path === "/market/cancelbuyorder" && data?.success === 1) {
            send({type: "cancelled", id});
        } else if (path === "/market/getbuyorderstatus" && data?.success === 1 && (data.purchased || !data.active)) {
            // Also for an order Steam's page cancelled itself, which bought nothing or a part
            const left = Number(data.quantity_remaining) || 0;
            const bought = data.purchased || left > 0 ? Math.max(0, Number(data.quantity) - left) || 0 : 0;
            send({type: "bought", id, remaining: left, bought, isClosed: !data.active && (left > 0 || !data.purchased)});
        }
    });
}());
