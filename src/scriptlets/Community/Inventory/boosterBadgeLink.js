(function() {
    const {label} = JSON.parse(document.currentScript.dataset.params);

    // Steam's own function, it draws a button for each of the item's actions
    const render = window.RenderItemInfo;
    if (typeof render !== "function") {
        return;
    }

    function isBooster(description) {
        return Number(description?.appid) === 753
            && (description.tags ?? []).some(tag => tag.category === "item_class" && tag.internal_name === "item_class_5");
    }

    /** Cards have this link from Steam, booster packs don't */
    function addBadgeLink(description) {
        const appid = parseInt(description?.market_hash_name);
        const actions = description?.owner_actions ?? [];
        if (!appid || !isBooster(description) || actions.some(({link}) => link.includes("/gamecards/"))) {
            return description;
        }
        return {
            ...description,
            owner_actions: [{name: label, link: `https://steamcommunity.com/my/gamecards/${appid}/`}, ...actions]
        };
    }

    window.RenderItemInfo = function(name, description, ...args) {
        return render.call(this, name, addBadgeLink(description), ...args);
    };

    // The first item is already open by now
    const item = window.g_ActiveInventory?.selectedItem;
    if (item && isBooster(item.description)) {
        const {
            appid, contextid, assetid, classid, instanceid, amount, missing, est_usd, asset_properties, asset_accessories
        } = item;
        window.RenderItemInfo(`iteminfo${window.iActiveSelectView}`, item.description, {
            appid, contextid, assetid, classid, instanceid, amount, missing, est_usd, asset_properties, asset_accessories
        });
    }
}());
