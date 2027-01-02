
export default {
    name: "Augmented Steam",
    short_name: "AS",
    description: "Augments your Steam Experience",
    icons: {
        128: "img/logo/as128.png",
        48: "img/logo/as48.png",
        32: "img/logo/as32.png"
    },
    manifest_version: 3,
    options_ui: {
        page: "html/options.html",
        open_in_tab: true
    },
    permissions: [
        "storage",
        "unlimitedStorage",
        "contextMenus",
        "webRequest"
    ],
    host_permissions: [
        "*://*.steampowered.com/*",
        "*://steamcommunity.com/*",
        "*://*.isthereanydeal.com/"
    ],
    optional_permissions: [],
    web_accessible_resources: [
        {
            resources: [
                "img/*",
                "css/*",
                "html/*",
                "scriptlets/*",
                "localization/*",
                "changelog.json",
                "*.map",
            ],
            matches: [
                "*://*.steampowered.com/*",
                "*://steamcommunity.com/*",
            ]
        }
    ],
    homepage_url: "https://augmentedsteam.com/",
    background: {},
    content_scripts: [
        {
            matches: [
                "*://store.steampowered.com/*",
                "*://steamcommunity.com/*"
            ],
            js: [
                "scriptlets/SteamScriptlet.js"
            ],
            run_at: "document_start",
            world: "MAIN"
        },
        {
            matches: [
                "*://steamcommunity.com/tradeoffer/*"
            ],
            js: [
                "scriptlets/Community/TradeOffer/tradeInventory.js"
            ],
            run_at: "document_start",
            world: "MAIN"
        },
        {
            matches: [
                "*://steamcommunity.com/id/*/badges*",
                "*://steamcommunity.com/profiles/*/badges*",
                "*://steamcommunity.com/id/*/gamecards/*",
                "*://steamcommunity.com/profiles/*/gamecards/*",
                "*://steamcommunity.com/tradingcards/boostercreator*",
                "*://steamcommunity.com//tradingcards/boostercreator*",
                "*://steamcommunity.com/id/*/inventory*",
                "*://steamcommunity.com/profiles/*/inventory*",
                "*://steamcommunity.com/market*",
                "*://steamcommunity.com/tradeoffer/*"
            ],
            css: [
                "css/hold.css"
            ],
            run_at: "document_start"
        }
    ]
};
