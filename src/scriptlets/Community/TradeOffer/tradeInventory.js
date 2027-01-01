/**
 * Runs in the page before Steam's own trade offer code starts.
 *
 * Steam loads a whole inventory, 2,000 items per request, before it shows any of it. It then builds a tile for every item,
 * and searching loads the picture of every match. This replaces those parts:
 * - tiles and pictures are made when they're needed
 * - large inventories show up after the first request, the rest is loaded for a search or on request
 * - what was loaded is saved, so opening the next trade offer doesn't load it again
 *
 * If something this relies on is missing, nothing is replaced.
 *
 * Prototype.js replaces Array.from, Array.prototype.entries, Object.values and others on this page, their results can differ.
 */
(function() {
    const PageSize = 16; // Steam's grid is 4 x 4
    const SmallParts = 3; // inventories of up to this many requests are always loaded in full
    const RequestGap = 500;
    const Minute = 60 * 1000;
    const SmallMaxAge = 60 * Minute;
    const LargeMaxAge = 24 * 60 * Minute;
    const Cooldown = 15 * Minute;
    const MaxSaved = 12;
    const ReloadSuffix = "~reload"; // a reload is saved under its own key until it has everything
    const LimitedKey = "as_trade_limited_until";
    const GoneKey = "as_trade_gone";

    const Inv = Symbol("inventory");
    const Draggable_ = Symbol("draggable");

    const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

    /* ---------- Saved inventories ---------- */

    const store = {
        db: null,

        open() {
            this.db ??= new Promise((resolve, reject) => {
                const request = indexedDB.open("as_trade_inventories", 1);
                request.onupgradeneeded = () => {
                    request.result.createObjectStore("meta", {keyPath: "key"});
                    request.result.createObjectStore("parts");
                };
                request.onsuccess = () => resolve(request.result);
                request.onerror = () => reject(request.error);
                request.onblocked = () => reject(new Error("blocked"));
            });
            return this.db;
        },

        async run(mode, action) {
            const db = await this.open();
            return new Promise((resolve, reject) => {
                const transaction = db.transaction(["meta", "parts"], mode);
                const request = action(transaction.objectStore("meta"), transaction.objectStore("parts"));
                transaction.oncomplete = () => resolve(request?.result);
                transaction.onerror = transaction.onabort = () => reject(transaction.error);
            });
        },

        range: key => IDBKeyRange.bound([key, 0], [key, Infinity]),

        async pack(text) {
            return new Response(new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer();
        },

        async unpack(buffer) {
            return new Response(new Blob([buffer]).stream().pipeThrough(new DecompressionStream("gzip"))).json();
        },

        getMeta(key) {
            return this.run("readonly", meta => meta.get(key));
        },

        async getParts(key) {
            const parts = await this.run("readonly", (_meta, parts) => parts.getAll(this.range(key)));
            return Promise.all(parts.map(part => this.unpack(part)));
        },

        /** Later parts are only added to the same copy they belong to, another window could have replaced or removed it */
        async addPart(meta, text) {
            const data = await this.pack(text);
            const index = meta.partCount - 1;
            await this.run("readwrite", (metas, parts) => {
                const save = () => {
                    parts.put(data, [meta.key, index]);
                    metas.put(meta);
                };
                if (index === 0) {
                    parts.delete(this.range(meta.key));
                    save();
                    return;
                }
                const request = metas.get(meta.key);
                request.onsuccess = () => {
                    if (request.result?.id === meta.id && request.result.partCount === index) {
                        save();
                    }
                };
            });
        },

        remove(key) {
            return this.run("readwrite", (metas, parts) => {
                metas.delete(key);
                parts.delete(this.range(key));
            });
        },

        /** A finished reload takes the place of the copy that was kept until now, in one step */
        replace(key, fromKey, id) {
            return this.run("readwrite", (metas, parts) => {
                const request = metas.get(fromKey);
                request.onsuccess = () => {
                    const meta = request.result;
                    if (meta?.id !== id || meta.next !== null) {
                        return;
                    }
                    const loaded = parts.getAll(this.range(fromKey));
                    loaded.onsuccess = () => {
                        if (loaded.result.length !== meta.partCount) {
                            return;
                        }
                        parts.delete(this.range(key));
                        loaded.result.forEach((data, index) => parts.put(data, [key, index]));
                        metas.put({...meta, key});
                        metas.delete(fromKey);
                        parts.delete(this.range(fromKey));
                    };
                };
            });
        },

        async cleanUp() {
            const all = await this.run("readonly", meta => meta.getAll());
            // A reload that never finished is of no use to a later page
            const unfinished = all.filter(meta => meta.key.endsWith(ReloadSuffix));
            const metas = all.filter(meta => !unfinished.includes(meta));
            metas.sort((a, b) => b.savedAt - a.savedAt);
            const outdated = metas.filter((meta, i) => i >= MaxSaved || Date.now() - meta.savedAt > LargeMaxAge);
            outdated.push(...unfinished.filter(meta => Math.abs(Date.now() - meta.savedAt) > SmallMaxAge));
            for (const meta of outdated) {
                await this.remove(meta.key);
            }
        }
    };

    /* ---------- Loading ---------- */

    const loaders = new Map();

    const getLimitedUntil = () => {
        const until = Number(localStorage.getItem(LimitedKey) ?? 0);
        return until > Date.now() ? until : null;
    };

    /** Offered items that weren't in the inventory when all of it was just loaded, so it isn't loaded again for those */
    const getGone = () => {
        let gone = {};
        try {
            gone = JSON.parse(localStorage.getItem(GoneKey)) ?? {};
        } catch {
            // starts over
        }
        return Object.fromEntries(Object.entries(gone).filter(([, {at}]) => Math.abs(Date.now() - at) < SmallMaxAge));
    };

    class TradeItem {} // gets `element` and `homeElement` in patchInventory

    class LoadError extends Error {
        constructor(status, json) {
            super("Loading failed");
            this.status = status;
            this.json = json;
        }
    }

    function mergeParts(json) {
        const result = {rgInventory: {}, rgCurrency: {}};

        const merge = (item, description) => {
            const merged = Object.assign(new TradeItem(), item, description);
            if (merged.tags) {
                merged.tags = [...merged.tags]; // each item gets tags of its own added
            }
            return merged;
        };

        if (json.rgInventory && !Array.isArray(json.rgInventory)) {
            for (const [id, item] of Object.entries(json.rgInventory)) {
                const merged = merge(item, json.rgDescriptions[`${item.classid}_${item.instanceid}`]);
                if (json.rgAssetProperties?.[item.id]) {
                    merged.asset_properties = [...json.rgAssetProperties[item.id]];
                }
                if (json.rgAssetAccessories?.[item.id]) {
                    merged.asset_accessories = [...json.rgAssetAccessories[item.id]];
                }
                result.rgInventory[id] = merged;
            }
        }
        if (json.rgCurrency && !Array.isArray(json.rgCurrency)) {
            for (const [id, item] of Object.entries(json.rgCurrency)) {
                result.rgCurrency[id] = merge(item, json.rgDescriptions[`${item.classid}_0`]);
            }
        }
        return result;
    }

    class Loader {
        constructor(isTheirs, appid, contextid, url, params, callbacks) {
            this.isTheirs = isTheirs;
            this.user = isTheirs ? UserThem : UserYou;
            this.appid = appid;
            this.contextid = contextid;
            this.url = url;
            this.params = params;
            this.callbacks = callbacks;

            const contextData = isTheirs ? g_rgPartnerAppContextData : g_rgAppContextData;
            const count = contextData?.[appid]?.rgContexts?.[contextid]?.asset_count;
            this.count = count === undefined || count === null ? null : Number(count);
            this.key = [g_steamID, isTheirs ? g_ulTradePartnerSteamID : g_steamID, appid, contextid].join("_");
            this.saveKey = this.key;

            this.reset();
            this.saving = Promise.resolve();
        }

        reset() {
            this.next = 0; // where the next request starts, null when everything is loaded
            this.partSize = 2000;
            this.partCount = 0;
            this.savedAt = Date.now();
            this.saveId = crypto.randomUUID();
            this.items = {rgInventory: {}, rgCurrency: {}};
            this.appInfo = {};
            this.isDelivered = false;
            this.isSaved = false; // shown from a saved copy
            this.isChanged = false; // the item count isn't the saved one anymore
            this.isLoading = false;
            this.isStopped = false;
            this.hasFailed = false;
        }

        get isLarge() {
            return this.count !== null && Math.ceil(this.count / this.partSize) > SmallParts;
        }

        get requestsLeft() {
            return this.next === null || this.count === null
                ? 0
                : Math.max(1, Math.ceil((this.count - this.next) / this.partSize));
        }

        getMissing() {
            return getOffered(this.isTheirs)
                .filter(asset => String(asset.appid) === this.appid && String(asset.contextid) === this.contextid)
                .map(asset => String(asset.assetid))
                .filter(id => !this.items.rgInventory[id]);
        }

        // Items that are in the offer already have to be there before Steam draws it
        hasOfferedItems() {
            return this.getMissing().length === 0;
        }

        canShow() {
            return this.partCount > 0 && (this.isStopped || (this.isLarge && this.hasOfferedItems()));
        }

        addPart(json) {
            const part = mergeParts(json);
            // An item turns up twice when the list changed between two requests
            for (const type of ["rgInventory", "rgCurrency"]) {
                for (const id of Object.keys(part[type])) {
                    if (this.items[type][id]) {
                        delete part[type][id];
                    }
                }
            }
            Object.assign(this.items.rgInventory, part.rgInventory);
            Object.assign(this.items.rgCurrency, part.rgCurrency);
            if (json.rgAppInfo) {
                this.appInfo = json.rgAppInfo;
            }

            const next = json.more ? Number(json.more_start) : null;
            if (this.partCount === 0 && next) {
                this.partSize = next;
            }
            this.next = next !== null && next > this.next ? next : null;
            this.partCount++;
            return part;
        }

        async request() {
            if (getLimitedUntil() !== null) {
                throw new LoadError(429, null);
            }

            const params = new URLSearchParams(this.params);
            if (this.next) {
                params.set("start", this.next);
            }
            this.lastRequest = Date.now();

            let response, text, json;
            try {
                response = await fetch(`${this.url}?${params}`, {
                    credentials: "same-origin",
                    headers: {"X-Requested-With": "XMLHttpRequest"}
                });
                text = await response.text();
                json = JSON.parse(text);
            } catch {
                json = null;
            }

            if (response?.status === 429) {
                localStorage.setItem(LimitedKey, String(Date.now() + Cooldown));
                document.dispatchEvent(new CustomEvent("as_trade_limited"));
            }
            if (!response?.ok || !json?.success) {
                throw new LoadError(response?.status, json);
            }

            const part = this.addPart(json);
            const missing = this.next === null && !this.isSaved ? this.getMissing() : [];
            if (missing.length > 0) {
                const gone = getGone();
                const ids = [...new Set([...gone[this.key]?.ids ?? [], ...missing])]; // of other offers too
                localStorage.setItem(GoneKey, JSON.stringify({...gone, [this.key]: {ids, at: Date.now()}}));
            }
            if (this.count !== null) {
                const {saveKey: key, count, savedAt, next, partCount, saveId: id} = this;
                this.saving = this.saving.then(() => store.addPart({key, count, savedAt, next, partCount, id}, text)).catch(() => {});
                if (next === null && key !== this.key) {
                    this.saveKey = this.key;
                    this.saving = this.saving.then(() => store.replace(this.key, key, id)).catch(() => {});
                }
            }
            return part;
        }

        async loadSaved(anyAge = false) {
            if (this.count === null) {
                return false;
            }
            const meta = await store.getMeta(this.key);
            if (!meta) {
                return false;
            }

            const isSame = meta.count === this.count;
            if (!anyAge) {
                const canUse = this.isLarge && meta.next === null
                    ? true // the user decides about loading it again, that takes many requests
                    : isSame && (this.isLarge || meta.next === null);
                const maxAge = this.isLarge && meta.next === null ? LargeMaxAge : SmallMaxAge;
                const age = Date.now() - meta.savedAt;
                if (!canUse || age > maxAge || age < 0) {
                    return false;
                }
            }

            const parts = await store.getParts(this.key);
            if (parts.length === 0 || parts.length !== meta.partCount) {
                return false;
            }
            for (const part of parts) {
                this.addPart(part);
            }
            // An offered item that's missing can be new, also when the count is the same
            const gone = getGone()[this.key]?.ids ?? [];
            const canBeNew = meta.next === null && this.getMissing().some(id => !gone.includes(id));
            if (this.next !== meta.next || (!anyAge && canBeNew)) {
                this.reset();
                return false;
            }

            this.saveId = meta.id;
            this.savedAt = meta.savedAt;
            this.isSaved = true;
            this.isChanged = !isSame;
            return true;
        }

        async start() {
            // Steam sends these requests too, for contexts it knows are empty
            if (this.count === 0 && this.appid === "753") {
                this.next = null;
                await Promise.resolve();
                this.deliver();
                return;
            }

            this.isLoading = true;
            sendState();

            try {
                await this.loadSaved();
            } catch {
                this.reset();
            }
            this.isLoading = true;

            try {
                while (this.next !== null && !this.canShow()) {
                    if (this.partCount > 0 && this.isLarge) {
                        await this.waitForGap();
                    }
                    await this.request();
                    sendState();
                }
            } catch (e) {
                this.hasFailed = true;
                if (this.partCount === 0) {
                    const hasOldCopy = await this.loadSaved(true).catch(() => false);
                    if (!hasOldCopy) {
                        this.fail(e);
                        return;
                    }
                }
            }

            this.isLoading = false;
            this.deliver();
        }

        waitForGap() {
            return sleep(Math.max(0, RequestGap - (Date.now() - this.lastRequest)));
        }

        fail(error) {
            this.isLoading = false;
            const transport = {responseJSON: error instanceof LoadError ? error.json : null, status: error.status};
            this.callbacks.onFailure?.(transport);
            this.callbacks.onComplete?.({responseJSON: {rgInventory: {}, rgCurrency: {}, rgAppInfo: {}, success: false}});
            sendState();
        }

        deliver() {
            this.isDelivered = true;
            const isEmpty = object => Object.keys(object).length === 0;
            const response = {
                responseJSON: {
                    success: true,
                    rgInventory: isEmpty(this.items.rgInventory) && this.next === null ? [] : this.items.rgInventory,
                    rgCurrency: isEmpty(this.items.rgCurrency) ? [] : this.items.rgCurrency,
                    rgAppInfo: this.appInfo
                }
            };
            this.callbacks.onSuccess?.(response);
            this.callbacks.onComplete?.(response);
            sendState();
        }

        /** Loads the rest of a large inventory, or only the next `parts` of it */
        async loadMore(parts = Infinity) {
            this.wanted = Math.max(this.wanted ?? 0, parts);
            if (this.isLoading || !this.isDelivered || this.next === null) {
                return;
            }

            this.isLoading = true;
            this.isStopped = false;
            this.hasFailed = false;
            sendState();

            const {items} = this; // a different object after reloading
            try {
                while (this.next !== null && this.wanted > 0) {
                    await this.waitForGap();
                    if (this.isStopped || this.items !== items) {
                        break;
                    }
                    this.wanted--;
                    const part = await this.request();
                    if (this.items !== items) {
                        return;
                    }
                    extendInventory(this, part);
                    sendState();
                }
            } catch {
                this.hasFailed = true;
            }

            this.wanted = 0;
            this.isLoading = false;
            const inventory = this.user.GetContext(this.appid, this.contextid)?.inventory;
            if (inventory) {
                refreshTags(inventory);
            }
            sendState();
        }

        /** Called when a search or the last page needs items that aren't loaded yet */
        needMore(parts) {
            if (!this.isStopped && !this.hasFailed && getLimitedUntil() === null) {
                this.loadMore(parts);
            }
        }

        stop() {
            this.isStopped = this.isStopped || this.isLoading;
            this.wanted = 0;
        }

        /** @param parts How many more to load after what can be shown */
        async reload(parts = Infinity) {
            if (this.isLoading) {
                return;
            }
            const previous = {...this};
            this.reset();
            // The saved copy stays until this one is complete: failing or stopping part way must not cost it
            this.saveKey = this.key + ReloadSuffix;
            this.isLoading = true;
            sendState();

            try {
                do {
                    await this.waitForGap();
                    await this.request();
                    sendState();
                } while (this.next !== null && !this.canShow());
            } catch {
                const {saveKey} = this;
                this.saving = this.saving.then(() => store.remove(saveKey)).catch(() => {});
                Object.assign(this, previous, {isLoading: false, hasFailed: true}); // that list is still shown
                sendState();
                return;
            }

            this.isLoading = false;
            replaceInventory(this);
            if (!this.isStopped && parts > 0) {
                this.loadMore(parts);
            }
        }
    }

    function requestFullInventory(url, params, onSuccess, onFailure, onComplete) {
        const isTheirs = params.partner !== undefined;
        let {appid, contextid} = params;
        if (!isTheirs) {
            [, appid, contextid] = url.match(/\/(\d+)\/(\d+)\/$/);
        }

        const loader = new Loader(isTheirs, String(appid), String(contextid), url, params, {onSuccess, onFailure, onComplete});
        loaders.set([isTheirs, appid, contextid].join("_"), loader);
        loader.start();
    }

    /** More than one for "All Steam items" */
    function getLoaders(inventory) {
        const contextids = inventory?.bIsAppwideInventory ? inventory.GetContextIds() : [inventory?.contextid];
        return contextids
            .map(contextid => loaders.get([inventory?.owner === UserThem, inventory?.appid, contextid].join("_")))
            .filter(loader => loader);
    }

    function getOffered(isTheirs) {
        const {assets} = g_rgCurrentTradeStatus[isTheirs ? "them" : "me"];
        return Object.keys(assets ?? {}).map(slot => assets[slot]);
    }

    // The saved copy has items in it that were traded away
    function forgetTraded() {
        for (const loader of loaders.values()) {
            const isTraded = getOffered(loader.isTheirs).some(asset => String(asset.appid) === loader.appid);
            if (!loader.isTheirs || (isTraded && !loader.isLarge)) {
                store.remove(loader.key).catch(() => {});
                store.remove(loader.key + ReloadSuffix).catch(() => {});
            }
        }
    }

    /* ---------- Showing ---------- */

    // jQuery and Prototype both add to elements, `new Element` gives Steam's code what it expects
    const createPage = () => new Element("div", {"class": "inventory_page"});

    function buildTile(item) {
        const inventory = item[Inv];
        let element;
        try {
            element = inventory.BuildItemElement(item);
        } catch {
            element = inventory.BuildUnknownItemElement(inventory.appid, inventory.contextid, item.id);
        }

        const holder = new Element("div", {"class": "itemHolder"});
        holder.appendChild(element);
        holder.rgItem = element.rgItem;
        CreateItemContextMenuButton(holder, inventory.getCompositeID(), inventory.owner);

        item.element = element;
        item.homeElement = holder;
        if (!g_bReadOnly) {
            makeDraggable(item);
        }
    }

    function makeDraggable(item) {
        if (item[Draggable_]) {
            return;
        }
        item[Draggable_] = true;
        if (item.is_stackable) {
            MakeCurrencyDraggable(item.element);
        } else {
            MakeItemDraggable(item.element);
        }
    }

    for (const name of ["element", "homeElement"]) {
        Object.defineProperty(TradeItem.prototype, name, {
            get() {
                if (!this[Inv]) {
                    return undefined;
                }
                buildTile(this);
                return this[name];
            },
            set(value) {
                Object.defineProperty(this, name, {value, writable: true, configurable: true, enumerable: true});
            }
        });
    }

    function addItems(inventory, items) {
        const list = [];
        for (const id of Object.keys(items ?? {})) {
            list.push(items[id]);
        }
        list.sort((a, b) => a.pos - b.pos);
        for (const item of list) {
            item[Inv] = inventory;
            if (inventory.owner === UserThem) {
                item.is_their_item = true;
            }
            inventory.as_items.push(item);
        }
        return list;
    }

    const getItems = inventory => inventory.bIsAppwideInventory
        ? inventory.rgContextIds.flatMap(contextid => inventory.rgChildInventories[contextid]?.as_items ?? [])
        : inventory.as_items ?? [];

    function clearPages(inventory) {
        if (inventory.bInPagingTransition) {
            inventory.transitionEffect?.cancel();
            inventory.bInPagingTransition = false;
            inventory.elInventory.style.left = "0px";
            inventory.elInventory.style.width = "";
            $("inventories").style.overflow = "";
        }
        inventory.elInventory.replaceChildren(new Element("div", {style: "clear: inline-start;"}));
        inventory.pageList = [];
        inventory.m_rgLazyLoadImages = [];
    }

    function addToPages(inventory, items) {
        const size = g_bEnableDynamicSizing ? Infinity : PageSize;
        const pages = inventory.pageList;
        let page = pages.at(-1);
        for (const item of items) {
            if (!page || page.as_items.length >= size) {
                page = addPage(inventory);
            }
            page.as_items.push(item);
        }
        if (pages.length === 0) {
            addPage(inventory);
        }
        inventory.pageTotal = pages.length;
    }

    function addPage(inventory) {
        const page = createPage();
        page.as_items = [];
        page.as_filled = 0;
        page.iPage = inventory.pageList.length;
        page.hide();
        inventory.elInventory.insertBefore(page, inventory.elInventory.lastChild);
        inventory.pageList.push(page);
        return page;
    }

    function layoutPages() {
        // Steam lays the pages out again when the window becomes small or large, that keeps the search
        const items = this === g_ActiveInventory && this.bFilterApplied
            ? getItems(this).filter(createFilter(getTerms(Filter.strLastFilter), Filter.rgCurrentTags))
            : getItems(this);
        clearPages(this);
        addToPages(this, items);
        this.bNeedsRepagination = false;
    }

    function loadPageImages(page) {
        if (g_bEnableDynamicSizing) {
            setTimeout(fillVisible, 1);
            return;
        }

        // "All Steam items" and the separate lists share their tiles, so they can be on a page of the other one
        const holders = page.as_items.map(item => item.homeElement);
        if (page.childElementCount !== PageSize || holders.some((holder, i) => page.children[i] !== holder)) {
            page.replaceChildren(...holders);
            while (page.childElementCount < PageSize) {
                page.appendChild(new Element("div", {"class": "itemHolder disabled"}));
            }
        }
        for (const item of page.as_items) {
            this.LoadItemImage(item.element);
        }
    }

    /** The small screen layout has all items on one page that scrolls */
    function fillVisible() {
        const inventory = g_ActiveInventory;
        const page = inventory?.pageList?.[0];
        if (!g_bEnableDynamicSizing || !page?.as_items) {
            return;
        }

        for (;;) {
            // Not the page itself, its height is 0 where the items float
            const {bottom, height} = (page.lastElementChild ?? page).getBoundingClientRect();
            if ((page.as_filled > 0 && height === 0) || bottom > window.innerHeight * 2.5) {
                return;
            }
            const items = page.as_items.slice(page.as_filled, page.as_filled + 60);
            if (items.length === 0) {
                getLoaders(inventory).forEach(loader => loader.needMore(1));
                return;
            }
            page.append(...items.map(item => item.homeElement));
            items.forEach(item => inventory.LoadItemImage(item.element));
            page.as_filled += items.length;
        }
    }

    function createFilter(terms, tags) {
        if (!terms && Object.values(tags).length === 0) {
            return () => true;
        }
        // Copies of an item have the same description
        const results = new Map();
        return item => {
            const key = `${item.classid}_${item.instanceid}`;
            let result = results.get(key);
            if (result === undefined) {
                result = Filter.MatchItem({rgItem: item}, terms, tags);
                results.set(key, result);
            }
            return result;
        };
    }

    function getTerms(filter) {
        return filter.length > 0 && filter.split(" ").map(term => new RegExp(RegExp.escape(term), "i"));
    }

    function applyFilter(value) {
        const inventory = g_ActiveInventory;
        // Steam filters once more before it switches from a list that was just replaced
        if (!inventory?.elInventory || inventory.BIsEmptyInventory()) {
            return;
        }

        const filter = value.trim();
        const hasTags = Object.values(this.rgCurrentTags).length > 0;
        if (filter === this.strLastFilter && !hasTags && Object.values(this.rgLastTags).length === 0) {
            return;
        }
        this.strLastFilter = filter;

        const isFiltered = filter.length > 0 || hasTags;
        const items = getItems(inventory).filter(createFilter(getTerms(filter), this.rgCurrentTags));
        const {pageCurrent} = inventory;
        clearPages(inventory);
        addToPages(inventory, items);
        inventory.SetActivePage(pageCurrent < inventory.pageTotal ? pageCurrent : 0);
        inventory.bFilterApplied = isFiltered;

        $("inventories").classList.toggle("filtered", isFiltered);
        $("filter_control")?.classList.toggle("filtered", filter.length > 0);
        $("filter_clear_btn")?.[filter.length > 0 ? "show" : "hide"]();
        showEmptyFilter(items.length === 0);

        if (isFiltered) {
            getLoaders(inventory).forEach(loader => loader.needMore());
        }
    }

    function showEmptyFilter(isEmpty) {
        const message = $("empty_filtered_inventory_page");
        if (message) {
            message[isEmpty ? "show" : "hide"]();
            $("active_inventory_page")?.[isEmpty ? "hide" : "show"]();
        }
    }

    function countTags(inventory, tags) {
        for (const [name, category] of Object.entries(tags)) {
            const known = inventory.tags[name] ??= {name: category.name, tags: {}};
            for (const [id, tag] of Object.entries(category.tags)) {
                if (known.tags[id]) {
                    known.tags[id].count += tag.count;
                } else {
                    known.tags[id] = {...tag};
                }
            }
        }
    }

    const getAppwide = loader => loader.user.BIsSingleContextApp(loader.appid)
        ? null
        : loader.user.GetContext(loader.appid, APPWIDE_CONTEXT)?.inventory;

    /** Adds the items of another request to an inventory that's already shown */
    function extendInventory(loader, part) {
        const inventory = loader.user.GetContext(loader.appid, loader.contextid)?.inventory;
        if (!inventory?.rgInventory || inventory.BIsPendingInventory()) {
            return;
        }

        const items = part.rgInventory;
        // Steam's constructor prepares the items and counts their tags
        const {tags} = new CInventory(loader.user, inventory.appid, inventory.contextid, items, null);
        Object.assign(inventory.rgInventory, items);
        countTags(inventory, tags);
        const appwide = getAppwide(loader);
        if (appwide && !appwide.BIsPendingInventory()) {
            countTags(appwide, tags);
        }

        if (inventory.initialized) {
            showItems(inventory, appwide, addItems(inventory, items));
        }

        // Steam shows them as unknown items until they're loaded
        const isOffered = getOffered(loader.isTheirs).some(asset => String(asset.appid) === loader.appid
            && String(asset.contextid) === loader.contextid
            && items[asset.assetid]);
        if (isOffered) {
            RedrawCurrentTradeStatus();
        }
    }

    function showItems(inventory, appwide, added) {
        for (const shown of [inventory, appwide]) {
            if (!shown?.pageList) {
                continue;
            }
            if (shown !== g_ActiveInventory) {
                shown.bNeedsRepagination = true;
                continue;
            }

            const filter = createFilter(getTerms(Filter.strLastFilter), Filter.rgCurrentTags);
            const wasEmpty = shown.pageList[0].as_items.length === 0;
            const matches = added.filter(filter);
            addToPages(shown, matches);
            shown.UpdatePageCounts();
            if (shown.pageTotal > 1) {
                $("inventory_pagecontrols").style.visibility = "";
            }
            if (wasEmpty && matches.length > 0) {
                showEmptyFilter(false);
            }
            if (g_bEnableDynamicSizing) {
                fillVisible();
            } else {
                for (const page of shown.pageList.slice(Math.max(0, shown.pageCurrent - 1), shown.pageCurrent + 2)) {
                    shown.LoadPageImages(page);
                }
            }
        }
    }

    function replaceInventory(loader) {
        const {user, appid, contextid} = loader;
        const old = user.GetContext(appid, contextid).inventory;
        if (old) {
            old.pageCurrent = 0; // Steam would open that page before the new one has any
        }
        const appwide = getAppwide(loader);
        if (appwide) {
            appwide.bNeedsRepagination = true;
            appwide.pageCurrent = 0;
        }

        // Swaps the tiles in the offer for the new ones. Items that are gone keep theirs, so they can be taken out.
        for (const element of $$("#your_slots .item, #their_slots .item")) {
            const item = element.rgItem;
            if (item && (item.parent_item ?? item)[Inv] === old && loader.items.rgInventory[item.id]) {
                item.unknown = true;
            }
        }

        user.cLoadsInFlight++;
        loader.deliver();
    }

    /* The advanced filters are built when they're opened */

    let buildTagFilters;

    function openTagFilters(inventory) {
        if (inventory?.as_hasNewTags && inventory.elTagContainer) {
            inventory.as_hasNewTags = false;
            buildTagFilters.call(inventory);
        }
    }

    function refreshTags(inventory) {
        const appwide = inventory.owner.BIsSingleContextApp(inventory.appid)
            ? null
            : inventory.owner.GetContext(inventory.appid, APPWIDE_CONTEXT)?.inventory;
        for (const shown of [inventory, appwide]) {
            if (!shown?.elTagContainer) {
                continue;
            }
            shown.as_hasNewTags = true;
            if (shown === g_ActiveInventory && $("filter_options")?.hasClassName("filter_expanded")) {
                const checked = new Set([...shown.elTagContainer.querySelectorAll("input:checked")].map(input => input.id));
                openTagFilters(shown);
                for (const input of shown.elTagContainer.querySelectorAll("input")) {
                    if (checked.has(input.id)) {
                        input.checked = true;
                        input.parentElement.classList.add("filtered");
                    }
                }
            }
        }
    }

    /* ---------- The line below the inventory, shown by FTradeInventory ---------- */

    let limitTimer;

    function sendState() {
        const limitedUntil = getLimitedUntil();
        clearTimeout(limitTimer);
        if (limitedUntil !== null) {
            limitTimer = setTimeout(sendState, limitedUntil - Date.now() + 500);
        }

        const active = getLoaders(g_ActiveInventory);
        const isUnavailable = active.some(loader => loader.hasFailed && !loader.isDelivered);
        const sum = get => {
            let total = 0;
            for (const loader of active) {
                total += get(loader);
            }
            return total;
        };
        const saved = active.filter(loader => loader.isSaved);
        const state = active.length === 0 ? null : {
            isLarge: active.some(loader => loader.isLarge),
            isLoading: active.some(loader => loader.isLoading),
            hasFailed: active.some(loader => loader.hasFailed),
            isComplete: active.every(loader => loader.next === null),
            isStopped: active.some(loader => loader.isStopped),
            loaded: isUnavailable ? 0 : sum(loader => loader.next === null ? loader.count ?? 0 : loader.next),
            total: sum(loader => loader.count ?? 0),
            requestsLeft: sum(loader => loader.requestsLeft),
            requestsAll: sum(loader => loader.count ? Math.ceil(loader.count / loader.partSize) : 0),
            savedAt: saved.length > 0 ? Math.min(...saved.map(loader => loader.savedAt)) : null,
            isChanged: saved.some(loader => loader.isChanged),
            limitedUntil
        };
        document.dispatchEvent(new CustomEvent("as_trade_inventory", {detail: JSON.stringify(state)}));
    }

    document.addEventListener("as_trade_inventory_do", ({detail}) => {
        const active = getLoaders(window.g_ActiveInventory);
        if (detail === "loadAll") {
            if (active.some(loader => loader.hasFailed && !loader.isDelivered)) {
                const {owner, appid, contextid} = g_ActiveInventory;
                TradePageSelectInventory(owner, appid, contextid, true); // requests the lists that are missing
            } else {
                active.forEach(loader => loader.loadMore());
            }
        } else if (detail === "stop") {
            active.forEach(loader => loader.stop());
        } else if (detail === "reload") {
            active.forEach(loader => loader.count !== 0 && loader.reload());
        }
        if (isPatched) {
            sendState();
        }
    });

    /* ---------- Items for another account of the user, asked for by FFillGems ---------- */

    const GemsPerSack = 1000;
    const SackHash = "753-Sack of Gems";
    const GemsHash = "753-Gems";

    const getCopies = item => Number(item.original_amount ?? item.amount ?? 1);

    /** The items of each market hash, once there are enough of them or nothing more to load. Null when it can't be loaded. */
    async function findItems(hashes, isEnough) {
        const getInventory = () => UserYou.GetContext(753, 6)?.inventory;
        TradePageSelectInventory(UserYou, 753, "6");
        const getLoader = () => loaders.get("false_753_6");
        while (!getInventory() || getInventory().BIsPendingInventory()) {
            if (getLoader()?.hasFailed && !getLoader().isLoading) {
                return null;
            }
            await sleep(200);
        }

        const find = () => {
            const found = new Map(hashes.map(hash => [hash, []]));
            const {rgInventory} = getInventory();
            for (const id of Object.keys(rgInventory ?? {})) {
                found.get(rgInventory[id].market_hash_name)?.push(rgInventory[id]);
            }
            return found;
        };

        const loader = getLoader();
        // A saved copy can have items that are used up by now, or miss new ones
        if (loader?.isSaved && !loader.isLoading && (loader.isChanged || (loader.next === null && !isEnough(find())))) {
            await loader.reload(0); // the rest only as far as it's needed
        }
        while (loader && !isEnough(find()) && (loader.isLoading || loader.next !== null)) {
            if (loader.hasFailed || loader.isStopped || (!loader.isLoading && getLimitedUntil() !== null)) {
                return {found: find(), isPart: true};
            }
            if (!loader.isLoading) {
                loader.needMore(1);
            }
            await sleep(200);
        }
        return {found: find(), isPart: Boolean(loader?.hasFailed)};
    }

    async function fillOffer({from, to, kind, amount, items}) {
        const answer = {sacks: 0, gems: 0, items: 0, problem: null};
        if (from !== g_steamID || to !== g_ulTradePartnerSteamID) {
            return {...answer, problem: "account"};
        }
        const isEmpty = () => getOffered(false).length === 0 && getOffered(true).length === 0;
        if (!isEmpty()) {
            return {...answer, problem: "offer"};
        }

        const count = (found, hash) => {
            let total = 0;
            for (const item of found.get(hash)) {
                total += getCopies(item);
            }
            return total;
        };
        /** How many of each go in */
        const getWanted = found => {
            if (kind === "items") {
                return new Map(items.map(item => [item.hash, Math.min(item.count, count(found, item.hash))]));
            }
            const sacks = kind === "gems" ? 0 : Math.min(kind === "sacks" ? amount : Math.floor(amount / GemsPerSack), count(found, SackHash));
            const left = kind === "sacks" ? 0 : amount - sacks * GemsPerSack;
            return new Map([[SackHash, sacks], [GemsHash, Math.min(left, count(found, GemsHash))]]);
        };
        const isEnough = found => {
            let total = 0;
            getWanted(found).forEach((copies, hash) => {
                total += kind === "value" && hash === SackHash ? copies * GemsPerSack : copies;
            });
            return total >= amount;
        };

        const result = await findItems(kind === "items" ? items.map(({hash}) => hash) : [SackHash, GemsHash], isEnough);
        if (!result) {
            return {...answer, problem: "load"};
        }
        if (!isEmpty()) {
            return {...answer, problem: "offer"}; // the user picked something in the meantime
        }

        const {found, isPart} = result;
        getWanted(found).forEach((copies, hash) => {
            let left = copies;
            for (const item of found.get(hash)) {
                const part = Math.min(left, getCopies(item));
                if (part <= 0) {
                    break;
                }
                SetStackableItemInTrade(item, part);
                left -= part;
            }
        });
        // What's in the offer now, Steam's code can refuse an item
        const offered = new Map(getOffered(false).map(asset => [String(asset.assetid), Number(asset.amount)]));
        found.forEach((list, hash) => {
            const type = kind === "items" ? "items" : hash === SackHash ? "sacks" : "gems";
            for (const item of list) {
                answer[type] += offered.get(String(item.id)) ?? 0;
            }
        });
        return {...answer, problem: isPart && !isEnough(found) ? "load" : null};
    }

    document.addEventListener("as_trade_fill", async({detail}) => {
        let result;
        try {
            const end = Date.now() + 10 * 1000;
            while (!(window.g_bTradeOffer && window.UserYou?.GetContext(753, 6)) && Date.now() < end) {
                await sleep(100);
            }
            document.dispatchEvent(new CustomEvent("as_trade_fill_state", {detail: "null"})); // it's on its way
            result = await fillOffer(JSON.parse(detail));
        } catch (e) {
            console.error(e);
            result = {sacks: 0, gems: 0, items: 0, problem: "load"};
        }
        document.dispatchEvent(new CustomEvent("as_trade_fill_state", {detail: JSON.stringify(result)}));
    });

    /* ---------- Replacing Steam's functions ---------- */

    let isPatched = false;

    function isSupported() {
        const functions = [
            window.RequestFullInventory, window.CreateItemContextMenuButton, window.MakeItemDraggable, window.MakeCurrencyDraggable,
            window.SelectInventoryFromUser, window.ShowTagFilters, window.BeginTradeOffer, window.CompressionStream,
            window.Filter?.ApplyFilter, window.Filter?.MatchItem, window.UserYou?.GetContext, window.UserThem?.GetContext
        ];
        const methods = [
            "BuildInventoryDisplayElements", "MakeElementsDraggable", "BuildInventoryTagFilters", "BuildItemElement", "LayoutPages",
            "LoadPageImages", "LoadItemImage", "PreloadPageImages", "SetActivePage", "UpdatePageCounts", "getCompositeID"
        ];
        return functions.every(value => typeof value === "function")
            && [window.CInventory, window.CAppwideInventory].every(value => typeof value === "function")
            && methods.every(name => typeof CInventory.prototype[name] === "function")
            && typeof window.g_rgAppContextData === "object"
            && typeof window.g_steamID === "string";
    }

    function patch() {
        const inventory = CInventory.prototype;
        buildTagFilters = inventory.BuildInventoryTagFilters;
        const {PreloadPageImages: preloadPageImages} = inventory;

        inventory.BuildInventoryDisplayElements = function() {
            this.as_items = [];
            const currencies = {};
            for (const id of Object.keys(this.rgCurrency ?? {})) {
                const currency = this.rgCurrency[id];
                const isHidden = CurrencyIsWalletFunds(currency) && (g_bWalletTradeUnavailable
                    || (typeof g_rgWalletInfo !== "undefined" && g_rgWalletInfo.wallet_currency !== currency.id % 1000));
                if (!isHidden) {
                    currencies[id] = currency;
                }
            }
            addItems(this, currencies);
            addItems(this, this.rgInventory);
        };
        inventory.MakeElementsDraggable = function() {
            for (const item of this.as_items ?? []) {
                if (Object.hasOwn(item, "element")) {
                    makeDraggable(item);
                }
            }
        };
        inventory.BuildInventoryTagFilters = function() {
            this.as_hasNewTags = true;
        };
        inventory.LayoutPages = layoutPages;
        CAppwideInventory.prototype.LayoutPages = layoutPages;
        inventory.LoadPageImages = loadPageImages;
        inventory.PreloadPageImages = function(page) {
            preloadPageImages.call(this, page);
            if (!g_bEnableDynamicSizing && page >= this.pageTotal - 2) {
                getLoaders(this).forEach(loader => loader.needMore(1));
            }
        };

        Filter.ApplyFilter = function(value) {
            // Steam calls this before it takes an item out of the offer, that has to happen in any case
            try {
                applyFilter.call(this, value);
            } catch (e) {
                console.error(e);
            }
        };

        const {ShowTagFilters: showTagFilters, SelectInventoryFromUser: selectInventory} = window;
        window.ShowTagFilters = function() {
            openTagFilters(g_ActiveInventory);
            return showTagFilters.apply(this, arguments);
        };
        window.SelectInventoryFromUser = function() {
            const result = selectInventory.apply(this, arguments);
            // Steam clears the ticked filters right after this, but filters the newly opened inventory with them first
            if (result && Object.values(Filter.rgCurrentTags).length > 0) {
                Filter.rgLastTags = Filter.rgCurrentTags;
                Filter.rgCurrentTags = {};
            }
            sendState();
            return result;
        };
        window.RequestFullInventory = requestFullInventory;

        $J(window).on("scroll.AsTradeInventory resize.AsTradeInventory", fillVisible);
        // Before the answer, the page can close right after it
        $J(document).ajaxSend((_event, _xhr, {url}) => {
            if (/\/tradeoffer\/\d+\/accept/.test(url)) {
                document.dispatchEvent(new CustomEvent("as_trade_accepted", {
                    detail: JSON.stringify({steamId: g_steamID, partner: g_ulTradePartnerSteamID})
                }));
            }
        });
        $J(document).ajaxSuccess((_event, _xhr, {url}) => {
            if (/\/tradeoffer\/(new\/send|\d+\/accept)/.test(url)) {
                forgetTraded();
            }
        });
        store.cleanUp().catch(() => {});
        isPatched = true;
    }

    // Added before jQuery's own listener, so this runs first
    document.addEventListener("DOMContentLoaded", () => {
        if (isSupported()) {
            patch();
        }
    }, {once: true, capture: true});
})();
