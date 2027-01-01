/*
 * Tells the extension about buy orders that Steam's own pages place, cancel or fill. It only reads the replies.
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

    const pageFetch = window.fetch;
    window.fetch = function(...args) {
        const result = pageFetch.apply(this, args);
        result.then(response => {
            const [request, settings] = args;
            const url = new URL(request?.url ?? request, location.href);
            return url.pathname === "/market/actions" ? read(url, settings?.body, response.clone()) : null;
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
