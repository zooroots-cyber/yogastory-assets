/* Yoga Story: PostHog ecommerce tracking for Shoptet, version 1.5.
 * v1.5: measures the Shoptet add-on "Upsell" (Tezka vaha, upsell.tezkavaha.cz) in the cart:
 * upsell_view (offer rendered), upsell_add (item added from the offer),
 * upsell_order (every order; upsell_added says whether it contains an upsell item).
 * Requires posthog.init with: cookieless_mode: 'on_reject',
 * opt_out_capturing_by_default: true, person_profiles: 'never'.
 * Before a choice and after rejection PostHog measures cookieless; after analytics
 * consent this file calls posthog.opt_in_capturing(), so returning visitors are recognised.
 * This file does not initialize PostHog.
 * Analytics consent granted: keep last UTM campaign for 30 days on this origin.
 * Analytics consent denied/unknown: no persisted UTM or upsell attribution.
 * CRM: match order_reference_hash; deduplicate orders by shop + this hash.
 * 'order attribution updated' enriches an existing order; it is NOT another purchase.
 */
(function (window, document) {
    'use strict';

    if (window.__yogaStoryPostHogEcommerceV1) return;
    window.__yogaStoryPostHogEcommerceV1 = true;

    var initialized = false;
    var initAttempts = 0;
    var previousCart = {};
    var updateScheduled = false;
    var pendingUpsellClicks = {};
    var sentOrders = {};
    var UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'utm_id'];
    var MARKETING_STORAGE_KEY = 'ys_marketing_attribution_v1';
    var ORDER_ATTRIBUTION_STORAGE_KEY = 'ys_order_attribution_v1';
    var MARKETING_WINDOW_DAYS = 30;
    var MARKETING_WINDOW_MS = MARKETING_WINDOW_DAYS * 24 * 60 * 60 * 1000;
    var consentState = initialAnalyticsConsent();
    var shoptetConsentSeen = consentState.shoptet;
    var analyticsConsent = consentState.value;
    var landingCampaign = readLandingCampaign();
    var landingCampaignApplied = false;
    var marketingState = null;
    var marketingStorage = 'none';
    var attributionReason = 'no_utm';
    var completedOrder = null;
    var consentCallbackInstalled = false;
    var consentCallbackAttempts = 0;
    var UPSELL_STORAGE_KEY = 'ys_cart_upsell_attribution_v1';
    var UPSELL_WINDOW_MS = 24 * 60 * 60 * 1000;
    var upsellState = readUpsellState();
    var UPSELL_PROVIDER = 'shoptet_upsell_tezkavaha';
    var upsellViewsSent = {};

    // Trvale uloziste cteme a zapisujeme jen pri analytics === 'granted'.
    // Pri odmitnuti/neznamem souhlasu zustava zakladni cookieless mereni.
    function consentValue(value) {
        return value === 'granted' || value === 'denied' ? value : 'pending';
    }

    function nativeAnalyticsConsent() {
        var shoptet = window.shoptet;
        if (!shoptet || !shoptet.consent || typeof shoptet.consent.get !== 'function' ||
            !shoptet.config || typeof shoptet.config.cookiesConsentOptAnalytics === 'undefined') return null;
        try {
            // Cteme pouze stav souhlasu. isAccepted() bez aktivni listy vraci true,
            // proto vyzadujeme skutecny zaznam volby misto implicitniho povoleni.
            var record = shoptet.consent.get();
            if (!record || typeof record.consent !== 'string') return 'pending';
            return record.consent.split(',').indexOf(String(shoptet.config.cookiesConsentOptAnalytics)) !== -1
                ? 'granted' : 'denied';
        } catch (error) { return 'pending'; }
    }

    function initialAnalyticsConsent() {
        var result = { value: 'pending', shoptet: false };
        var fallback = 'pending';
        var entries = Array.isArray(window.dataLayer) ? window.dataLayer : [];
        for (var i = 0; i < entries.length; i++) {
            var entry = entries[i];
            if (entry && entry.cookie_consent && typeof entry.cookie_consent.analytics !== 'undefined') {
                result.value = consentValue(entry.cookie_consent.analytics);
                result.shoptet = true;
            } else if (entry && entry[0] === 'consent' &&
                (entry[1] === 'default' || entry[1] === 'update') && entry[2] &&
                typeof entry[2].analytics_storage !== 'undefined') {
                fallback = consentValue(entry[2].analytics_storage);
            }
        }
        // Nastaveni listy Shoptetu ma prednost pred obecnym GTM defaultem.
        if (!result.shoptet) result.value = fallback;
        var nativeValue = nativeAnalyticsConsent();
        if (nativeValue !== null) result = { value: nativeValue, shoptet: true };
        return result;
    }

    // v1.3: souhlas z listy Shoptetu predavame PostHogu (cookieless_mode: 'on_reject').
    // Bez souhlasu PostHog meri dal bez cookies, po souhlasu s trvalym ID.
    function syncPostHogConsent(value) {
        var posthog = window.posthog;
        if (!posthog || typeof posthog.opt_in_capturing !== 'function' ||
            typeof posthog.opt_out_capturing !== 'function' ||
            typeof posthog.has_opted_in_capturing !== 'function' ||
            typeof posthog.has_opted_out_capturing !== 'function') return;
        try {
            if (value === 'granted' && !posthog.has_opted_in_capturing()) {
                posthog.opt_in_capturing();
            } else if (value === 'denied' && !posthog.has_opted_out_capturing()) {
                posthog.opt_out_capturing();
            }
        } catch (error) {}
    }

    function syncNativeAnalyticsConsent() {
        var value = nativeAnalyticsConsent();
        if (value !== null && value !== analyticsConsent) applyAnalyticsConsent(value);
    }

    function removeAttributionStorage() {
        try { window.localStorage.removeItem(MARKETING_STORAGE_KEY); } catch (error) {}
        try { window.localStorage.removeItem(ORDER_ATTRIBUTION_STORAGE_KEY); } catch (error) {}
        try { window.sessionStorage.removeItem(UPSELL_STORAGE_KEY); } catch (error) {}
    }

    function copyCampaignParams(params) {
        var result = {};
        UTM_KEYS.forEach(function (key) {
            var value = params && typeof params[key] === 'string'
                ? cleanText(params[key], 250).replace(/[\u0000-\u001f\u007f]/g, '') : '';
            if (value) result[key] = value;
        });
        return result;
    }

    function readLandingCampaign() {
        try {
            var query = new window.URLSearchParams(window.location.search || '');
            var params = {};
            UTM_KEYS.forEach(function (key) {
                var value = query.get(key);
                if (value) params[key] = value;
            });
            params = copyCampaignParams(params);
            return Object.keys(params).length ? { capturedAt: Date.now(), params: params } : null;
        } catch (error) { return null; }
    }

    function validCampaign(campaign) {
        if (!campaign || typeof campaign.capturedAt !== 'number' ||
            !isFinite(campaign.capturedAt) || campaign.capturedAt <= 0 ||
            campaign.capturedAt > Date.now() ||
            Date.now() - campaign.capturedAt > MARKETING_WINDOW_MS) return null;
        var params = copyCampaignParams(campaign.params);
        return Object.keys(params).length ? { capturedAt: campaign.capturedAt, params: params } : null;
    }

    function refreshMarketingState() {
        if (analyticsConsent !== 'granted') return;
        var stored = null;
        var memoryFallback = marketingStorage === 'memory' ? marketingState : null;
        try {
            stored = JSON.parse(window.localStorage.getItem(MARKETING_STORAGE_KEY) || 'null');
            marketingStorage = 'localStorage';
        } catch (error) { marketingStorage = 'memory'; }
        var candidate = stored && stored.version === 1 ? stored
            : (marketingStorage === 'memory' ? marketingState : memoryFallback);
        if (candidate && !stored && memoryFallback) marketingStorage = 'memory';
        var last = candidate && validCampaign(candidate.last);
        var first = candidate && validCampaign(candidate.first);
        if (candidate && candidate.last && !last) attributionReason = 'expired';
        marketingState = last ? { version: 1, first: first || last, last: last } : null;

        if (landingCampaign && !landingCampaignApplied) {
            var incoming = validCampaign(landingCampaign);
            if (incoming) {
                marketingState = {
                    version: 1,
                    first: marketingState ? marketingState.first : incoming,
                    // Novou kampan nahradime celou; nesmisime dve ruzne UTM sady.
                    last: incoming
                };
                attributionReason = 'no_utm';
            }
            landingCampaignApplied = true;
            try {
                if (marketingState) {
                    window.localStorage.setItem(MARKETING_STORAGE_KEY, JSON.stringify(marketingState));
                    marketingStorage = 'localStorage';
                }
            } catch (error) { marketingStorage = 'memory'; }
        } else if (!marketingState && stored) {
            try { window.localStorage.removeItem(MARKETING_STORAGE_KEY); } catch (error) {}
        }
    }

    function marketingProperties() {
        // Odvolani v jine karte se projevi jeste pred dalsim ctenim/zapisem UTM.
        syncNativeAnalyticsConsent();
        refreshMarketingState();
        var last = analyticsConsent === 'granted' && marketingState ? marketingState.last : null;
        var first = last && marketingState.first;
        var properties = {
            marketing_attribution_version: 'ys_utm_v1',
            analytics_consent: analyticsConsent,
            utm_available: Boolean(last),
            utm_complete: Boolean(last && last.params.utm_source &&
                last.params.utm_medium && last.params.utm_campaign),
            marketing_attribution_status: last
                ? (marketingStorage === 'localStorage' ? 'attributed' : 'attributed_memory_only')
                : (analyticsConsent === 'granted' ? attributionReason
                    : (analyticsConsent === 'denied' ? 'consent_not_granted' : 'consent_pending')),
            attribution_model: last ? 'last_utm_touch' : 'unattributed',
            attribution_window_days: MARKETING_WINDOW_DAYS,
            attribution_storage: last ? marketingStorage : 'none',
            utm_captured_at: last ? new Date(last.capturedAt).toISOString() : null
        };
        UTM_KEYS.forEach(function (key) {
            // Explicitni null brani doplneni nesouvisejici sady z SDK.
            properties[key] = last && last.params[key] || null;
            properties['first_' + key] = first && first.params[key] || null;
        });
        return properties;
    }

    function orderMarketingProperties(referenceHash, replacement) {
        var current = replacement || marketingProperties();
        if (analyticsConsent !== 'granted' || !referenceHash) return current;
        // Pri navratu z platebni brany/obnoveni stranky nemeni nova kampan
        // uz zaznamenany puvod teze objednavky. V CRM se stale deduplikuje hash.
        try {
            var saved = JSON.parse(window.localStorage.getItem(ORDER_ATTRIBUTION_STORAGE_KEY) || 'null');
            var orders = saved && saved.version === 1 && Array.isArray(saved.orders) ? saved.orders : [];
            orders = orders.filter(function (entry) {
                return entry && typeof entry.capturedAt === 'number' &&
                    entry.capturedAt <= Date.now() &&
                    Date.now() - entry.capturedAt <= MARKETING_WINDOW_MS &&
                    typeof entry.referenceHash === 'string' && entry.properties &&
                    entry.properties.marketing_attribution_version === 'ys_utm_v1';
            });
            for (var i = 0; i < orders.length; i++) {
                if (orders[i].referenceHash === referenceHash) {
                    if (replacement) {
                        orders[i].properties = replacement;
                        window.localStorage.setItem(ORDER_ATTRIBUTION_STORAGE_KEY,
                            JSON.stringify({ version: 1, orders: orders }));
                    }
                    return orders[i].properties;
                }
            }
            // Pokud UTM zustaly jen v pameti, nedeklarujeme je jako trvale ulozene.
            orders.push({ referenceHash: referenceHash, capturedAt: Date.now(), properties: current });
            window.localStorage.setItem(ORDER_ATTRIBUTION_STORAGE_KEY,
                JSON.stringify({ version: 1, orders: orders.slice(-100) }));
        } catch (error) {}
        return current;
    }

    function sendLateOrderAttribution() {
        if (!completedOrder || completedOrder.attributed || analyticsConsent !== 'granted') return;
        var properties = marketingProperties();
        if (!properties.utm_available) return;
        properties.order_reference_hash = completedOrder.referenceHash;
        properties.order_observed_at = completedOrder.observedAt;
        properties.source_event = 'order completed';
        properties.$insert_id = 'ys_order_attribution_' + completedOrder.referenceHash;
        if (capture('order attribution updated', properties)) {
            completedOrder.attributed = true;
            // Do uloziste patri jen UTM vlastnosti, nikoli $insert_id opravne udalosti.
            orderMarketingProperties(completedOrder.referenceHash, marketingProperties());
        }
    }

    function applyAnalyticsConsent(value) {
        var next = consentValue(value);
        var nativeValue = nativeAnalyticsConsent();
        if (nativeValue !== null) next = nativeValue;
        if (next === analyticsConsent) return;
        var previous = analyticsConsent;
        analyticsConsent = next;
        syncPostHogConsent(next);
        if (next !== 'granted') {
            removeAttributionStorage();
            marketingState = null;
            marketingStorage = 'none';
            attributionReason = 'no_utm';
            landingCampaignApplied = false;
            // Odvolani souhlasu nesmi obnovit historicky puvod ani doporuceni.
            if (previous === 'granted') landingCampaign = null;
            upsellState = { version: 1, products: {}, lastOrder: null };
            pendingUpsellClicks = {};
        } else {
            refreshMarketingState();
            // V pameti mohl mezitim vzniknout potvrzeny upsell. Neztracime jej.
            var memoryProducts = upsellState.products;
            upsellState = readUpsellState();
            Object.keys(memoryProducts).forEach(function (code) {
                upsellState.products[code] = memoryProducts[code];
            });
            saveUpsellState();
            sendLateOrderAttribution();
        }
    }

    function observeConsentEntry(entry) {
        if (entry && entry.cookie_consent && typeof entry.cookie_consent.analytics !== 'undefined') {
            shoptetConsentSeen = true;
            applyAnalyticsConsent(entry.cookie_consent.analytics);
        } else if (!shoptetConsentSeen && entry && entry[0] === 'consent' &&
            (entry[1] === 'default' || entry[1] === 'update') && entry[2] &&
            typeof entry[2].analytics_storage !== 'undefined') {
            applyAnalyticsConsent(entry[2].analytics_storage);
        }
    }

    function installDataLayerConsentListener() {
        if (!Array.isArray(window.dataLayer)) window.dataLayer = [];
        var dataLayer = window.dataLayer;
        if (dataLayer.push.__ysConsentObserver) return;
        var previousPush = dataLayer.push;
        function consentAwarePush() {
            var result = previousPush.apply(this, arguments);
            for (var i = 0; i < arguments.length; i++) observeConsentEntry(arguments[i]);
            return result;
        }
        consentAwarePush.__ysConsentObserver = true;
        dataLayer.push = consentAwarePush;
    }

    function installShoptetConsentCallback() {
        if (consentCallbackInstalled) return;
        var shoptet = window.shoptet;
        if (!shoptet || !shoptet.consent || typeof shoptet.consent.onAccept !== 'function' ||
            !shoptet.config || typeof shoptet.config.cookiesConsentOptAnalytics === 'undefined') {
            consentCallbackAttempts += 1;
            if (consentCallbackAttempts <= 40) window.setTimeout(installShoptetConsentCallback, 250);
            return;
        }
        try {
            shoptet.consent.onAccept(function (agreements) {
                if (!Array.isArray(agreements)) return;
                shoptetConsentSeen = true;
                applyAnalyticsConsent(agreements.indexOf(shoptet.config.cookiesConsentOptAnalytics) !== -1
                    ? 'granted' : 'denied');
            });
            consentCallbackInstalled = true;
        } catch (error) {}
    }

    // Prirazeni upsellu funguje po souhlasu ve stejne karte, nejdele 24 hodin.
    function readUpsellState() {
        syncNativeAnalyticsConsent();
        if (analyticsConsent !== 'granted') return { version: 1, products: {}, lastOrder: null };
        try {
            var stored = JSON.parse(window.sessionStorage.getItem(UPSELL_STORAGE_KEY) || 'null');
            if (stored && stored.version === 1 && stored.products && typeof stored.products === 'object') {
                return stored;
            }
        } catch (error) {}
        return { version: 1, products: {}, lastOrder: null };
    }

    function saveUpsellState() {
        syncNativeAnalyticsConsent();
        if (analyticsConsent !== 'granted') return;
        try {
            window.sessionStorage.setItem(UPSELL_STORAGE_KEY, JSON.stringify(upsellState));
        } catch (error) {
            // Zakaz uloziste nesmi narusit kosik ani ostatni mereni.
        }
    }

    function pruneUpsellState() {
        var now = Date.now();
        Object.keys(upsellState.products).forEach(function (code) {
            var entry = upsellState.products[code];
            if (!entry || !(entry.quantity > 0) || !entry.confirmedAt ||
                now - entry.confirmedAt > UPSELL_WINDOW_MS || entry.confirmedAt > now) {
                delete upsellState.products[code];
            }
        });
        if (upsellState.lastOrder && now - upsellState.lastOrder.completedAt > UPSELL_WINDOW_MS) {
            upsellState.lastOrder = null;
        }
    }

    function reconcileUpsellCart(map) {
        pruneUpsellState();
        var quantities = {};
        mapValues(map).forEach(function (item) {
            if (item.product_code) {
                quantities[item.product_code] = (quantities[item.product_code] || 0) + item.quantity;
            }
        });
        Object.keys(upsellState.products).forEach(function (code) {
            var quantity = quantities[code] || 0;
            if (quantity <= 0) delete upsellState.products[code];
            else upsellState.products[code].quantity = Math.min(upsellState.products[code].quantity, quantity);
        });
        saveUpsellState();
    }

    // v1.4: upsell v kosiku (yogastory-upsell-kosik.js, blok #ys-upsell) oznacuje
    // tlacitka data-ys-price-id; puvodni #ys-cart-upsell [data-ys-add] zustava podporovan.
    function rememberUpsellClick(event) {
        var target = event.target;
        if (!target || typeof target.closest !== 'function') return;
        var button = target.closest('#ys-upsell button[data-ys-price-id], #ys-cart-upsell button[data-ys-add]');
        if (!button || button.disabled) return;
        var priceId = cleanText(button.getAttribute('data-ys-price-id'), 100);
        var code = cleanText(button.getAttribute('data-ys-add'), 100);
        if (!priceId && !code) return;
        var layer = getLayer();
        if (!layer || layer.pageType !== 'cart') return;
        var before = 0;
        mapValues(cartMap(layer)).forEach(function (item) {
            if ((priceId && item.price_id === priceId) || (code && item.product_code === code)) {
                before += item.quantity;
            }
        });
        var key = priceId ? 'pid:' + priceId : 'code:' + code;
        pendingUpsellClicks[key] = { quantityBefore: before, startedAt: Date.now(), amount: 1 };
    }

    // v1.5: doplnek Upsell (Tezka vaha). Dlazdice v kosiku posilaji udalost
    // UpsellAddonAddedToCart (jeste pred aktualizaci kosiku), sluzby
    // (zaskrtavatka „Spechate na balicek?“) zadnou udalost neposilaji.
    function quantityInCart(code) {
        var quantity = 0;
        mapValues(previousCart).forEach(function (item) {
            if (item.product_code === code) quantity += item.quantity;
        });
        return quantity;
    }

    function markUpsellPending(code, amount) {
        pendingUpsellClicks['code:' + code] = {
            quantityBefore: quantityInCart(code),
            startedAt: Date.now(),
            amount: amount > 0 ? amount : 1
        };
    }

    function upsellOfferPrices(detail) {
        var prices = {};
        var groups = [];
        if (detail && detail.products && detail.products.cart) groups.push(detail.products.cart);
        if (detail && Array.isArray(detail.offers)) groups.push(detail);
        groups.forEach(function (group) {
            (Array.isArray(group.offers) ? group.offers : []).forEach(function (entry) {
                var addons = entry && entry.offer && entry.offer.addons;
                if (!addons || typeof addons !== 'object') return;
                Object.keys(addons).forEach(function (code) {
                    var price = numberValue(addons[code] && addons[code].current_price_numeric);
                    if (price !== null) prices[cleanText(code, 100)] = price;
                });
            });
        });
        return prices;
    }

    function addonOffersInDom(placement) {
        var selector = placement === 'cart_services'
            ? '.up-cart-services-slot .up-cart-services-checkbox[data-code]'
            : '.up-cart-offers-slot .up-product-add-to-cart [data-code]';
        var offers = [];
        var seen = {};
        Array.prototype.forEach.call(document.querySelectorAll(selector), function (element) {
            var code = cleanText(element.getAttribute('data-code'), 100);
            if (!code || seen[code]) return;
            seen[code] = true;
            offers.push({
                code: code,
                offerId: cleanText(element.getAttribute('data-offer'), 50)
            });
        });
        return offers;
    }

    function captureAddonView(placement, detail, attempt) {
        var layer = getLayer();
        if (!layer || layer.pageType !== 'cart') return;
        if (!window.posthog || typeof window.posthog.capture !== 'function') {
            // Doplnek muze vykreslit nabidku driv, nez se nacte PostHog.
            if ((attempt || 0) < 20) {
                window.setTimeout(function () { captureAddonView(placement, detail, (attempt || 0) + 1); }, 500);
            }
            return;
        }
        var offers = addonOffersInDom(placement);
        if (!offers.length) return;
        var prices = upsellOfferPrices(detail);
        var codes = offers.map(function (offer) { return offer.code; });
        var key = placement + '|' + codes.slice().sort().join(',');
        // Doplnek prekresluje nabidku po kazde zmene kosiku; stejnou sadu posleme jednou.
        if (upsellViewsSent[key]) return;
        upsellViewsSent[key] = true;
        var offerIds = [];
        var value = 0;
        var complete = true;
        offers.forEach(function (offer) {
            if (offer.offerId && offerIds.indexOf(offer.offerId) === -1) offerIds.push(offer.offerId);
            // data-price u sluzeb nesedi s cenou v kosiku (39 vs. 49 Kc), proto ji nepouzivame.
            var price = placement === 'cart_services' ? null : prices[offer.code];
            if (typeof price === 'number') value += price; else complete = false;
        });
        var metrics = cartMetrics(layer, previousCart);
        capture('upsell_view', {
            upsell_provider: UPSELL_PROVIDER,
            upsell_placement: placement,
            upsell_items: codes,
            upsell_count: codes.length,
            upsell_offer_ids: offerIds,
            upsell_offered_value: complete ? value : null,
            cart_value: metrics.cart_value,
            items_count: metrics.items_count,
            amount_to_free_shipping: metrics.amount_to_free_shipping
        });
    }

    function onAddonAddedToCart(event) {
        var detail = event && event.detail || {};
        var code = cleanText(detail.code, 100);
        if (!code) return;
        var amount = numberValue(detail.amount) || 1;
        markUpsellPending(code, amount);
        var placement = cleanText(detail.placement, 40) || 'cart';
        var price = upsellLastPrices[code];
        capture('upsell_add', {
            upsell_provider: UPSELL_PROVIDER,
            upsell_placement: placement,
            upsell_location: cleanText(detail.location, 40),
            product_code: code,
            parent_product_code: cleanText(detail.parentProductCode, 100) || null,
            upsell_offer_id: detail.offerId != null ? cleanText(detail.offerId, 50) : null,
            quantity: amount,
            price: typeof price === 'number' ? price : null,
            value: typeof price === 'number' ? price * amount : null
        });
    }

    function onAddonServiceClick(event) {
        var target = event.target;
        if (!target || typeof target.closest !== 'function') return;
        // Klik na stitek vyvola i klik na zaskrtavatko, merime jen ten.
        // Stav je v teto fazi uz prepnuty: checked = zakaznik sluzbu pridava.
        var checkbox = target.closest('.up-cart-services-checkbox[data-code]');
        if (!checkbox || !checkbox.checked) return;
        var code = cleanText(checkbox.getAttribute('data-code'), 100);
        if (!code || quantityInCart(code) > 0) return;
        markUpsellPending(code, 1);
        // Skutecnou cenu sluzby nese nasledna udalost 'product added' a objednavka.
        var price = null;
        capture('upsell_add', {
            upsell_provider: UPSELL_PROVIDER,
            upsell_placement: 'cart_services',
            upsell_location: 'cart',
            product_code: code,
            parent_product_code: null,
            upsell_offer_id: cleanText(checkbox.getAttribute('data-offer'), 50) || null,
            quantity: 1,
            price: price,
            value: price
        });
    }

    var upsellLastPrices = {};
    function onAddonCartRendered(event) {
        var prices = upsellOfferPrices(event && event.detail);
        Object.keys(prices).forEach(function (code) { upsellLastPrices[code] = prices[code]; });
        captureAddonView('cart', event && event.detail);
    }

    function onAddonServicesRendered(event) {
        captureAddonView('cart_services', event && event.detail);
    }

    function pendingUpsellKey(item) {
        if (item.price_id && pendingUpsellClicks['pid:' + item.price_id]) return 'pid:' + item.price_id;
        if (item.product_code && pendingUpsellClicks['code:' + item.product_code]) return 'code:' + item.product_code;
        return '';
    }

    function applyUpsellChange(item, difference, properties) {
        var code = item.product_code;
        if (!code) return;
        pruneUpsellState();
        var pendingKey = pendingUpsellKey(item);
        var pending = pendingKey ? pendingUpsellClicks[pendingKey] : null;
        if (pending && Date.now() - pending.startedAt > 15000) {
            delete pendingUpsellClicks[pendingKey];
            pending = null;
        }
        if (difference > 0 && pending && item.quantity > pending.quantityBefore) {
            // Tlacitko doporuceni pridava jeden kus. Soubezne zmeny mnozstvi
            // nesmi umele zvysit pocet kusu pripsanych doporuceni.
            var attributed = Math.min(pending.amount || 1, difference, item.quantity - pending.quantityBefore);
            var existing = upsellState.products[code];
            upsellState.products[code] = {
                quantity: (existing ? existing.quantity : 0) + attributed,
                confirmedAt: Date.now()
            };
            properties.source = 'cart_upsell';
            properties.upsell_quantity = attributed;
            delete pendingUpsellClicks[pendingKey];
        } else if (difference < 0 && upsellState.products[code]) {
            // Pri odebrani konzervativne odepisujeme nejdrive doporucene kusy.
            var remaining = Math.max(0, upsellState.products[code].quantity + difference);
            properties.cart_upsell_removed_quantity = Math.min(-difference, upsellState.products[code].quantity);
            if (remaining) upsellState.products[code].quantity = remaining;
            else delete upsellState.products[code];
        }
        saveUpsellState();
    }

    function upsellOrderItems(items, referenceHash) {
        pruneUpsellState();
        if (!referenceHash) return [];
        if (upsellState.lastOrder && upsellState.lastOrder.referenceHash === referenceHash) {
            return upsellState.lastOrder.items;
        }
        var matched = [];
        var remaining = {};
        Object.keys(upsellState.products).forEach(function (code) {
            remaining[code] = upsellState.products[code].quantity;
        });
        items.forEach(function (item) {
            var quantity = Math.min(remaining[item.product_code] || 0, item.quantity);
            if (!(quantity > 0)) return;
            remaining[item.product_code] -= quantity;
            matched.push({
                product_code: item.product_code,
                product_name: item.product_name,
                product_group: item.product_group,
                quantity: quantity,
                price: item.price,
                value: item.price === null ? null : item.price * quantity
            });
        });
        return matched;
    }


    function cleanText(value, maxLength) {
        if (value === null || typeof value === 'undefined') return '';
        return String(value).trim().slice(0, maxLength || 200);
    }

    function numberValue(value) {
        if (value === null || value === '' || typeof value === 'undefined') {
            return null;
        }

        var parsed = typeof value === 'string'
            ? parseFloat(value.replace(/\s/g, '').replace(',', '.'))
            : Number(value);

        return isFinite(parsed) ? parsed : null;
    }

    function normalizeText(value) {
        var text = cleanText(value, 300).toLowerCase();

        if (typeof text.normalize === 'function') {
            text = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        }

        return text;
    }

    function productGroup(name, category) {
        var text = normalizeText(name + ' ' + category);
        var isSet = /\bset\b|sada|komplet|\+/.test(text);

        if (isSet) return 'set';
        if (/jin joga/.test(text)) return 'jin_karty';
        if (/mudr|cakr/.test(text)) return 'mudry_a_cakry';
        if (/denik/.test(text)) return 'jogovy_denik';
        if (/afirmac/.test(text)) return 'afirmacni_karty';
        if (/jogov.*kart/.test(text)) return 'jogove_karty';
        if (/plakat/.test(text)) return 'jogovy_plakat';
        if (/meditac|ritual/.test(text)) return 'meditace_a_ritualy';

        return 'ostatni';
    }

    function isSetProduct(name, category) {
        return productGroup(name, category) === 'set';
    }

    function getLayer() {
        try {
            if (typeof window.getShoptetDataLayer === 'function') {
                return window.getShoptetDataLayer() || null;
            }

            if (Array.isArray(window.dataLayer)) {
                for (var i = 0; i < window.dataLayer.length; i++) {
                    if (window.dataLayer[i] && window.dataLayer[i].shoptet) {
                        return window.dataLayer[i].shoptet;
                    }
                }
            }
        } catch (error) {
            return null;
        }

        return null;
    }

    function capture(eventName, properties) {
        if (!window.posthog || typeof window.posthog.capture !== 'function') {
            return false;
        }

        var layer = getLayer() || {};
        var payload = properties || {};

        if (!payload.marketing_attribution_version) {
            var attribution = marketingProperties();
            Object.keys(attribution).forEach(function (key) { payload[key] = attribution[key]; });
        }
        payload.analytics_version = 'ys_shoptet_v1_5';
        payload.page_type = cleanText(layer.pageType, 60);
        payload.currency = cleanText(
            payload.currency || layer.currency || 'CZK',
            10
        );

        try {
            window.posthog.capture(eventName, payload);
            return true;
        } catch (error) { return false; }
    }

    function firstProductCode(product) {
        if (!product) return '';
        if (product.code) return cleanText(product.code, 100);

        if (Array.isArray(product.codes) && product.codes[0]) {
            return cleanText(product.codes[0].code, 100);
        }

        return '';
    }

    function productProperties(product, layer) {
        var name = cleanText(product && product.name, 250);
        var category = cleanText(
            product && (product.defaultCategory || product.currentCategory),
            200
        );
        var price = numberValue(product && product.priceWithVat);

        return {
            product_id: cleanText(product && product.id, 100),
            product_code: firstProductCode(product),
            product_name: name,
            product_group: productGroup(name, category),
            category: category,
            brand: cleanText(product && product.manufacturer, 150),
            price: price,
            value: price,
            is_set: isSetProduct(name, category),
            has_variants: Boolean(product && product.hasVariants),
            currency: cleanText(
                (product && product.currency) ||
                (layer && layer.currency) ||
                'CZK',
                10
            )
        };
    }

    function cartItems(layer) {
        if (!layer) return [];

        if (
            layer.cartInfo &&
            Array.isArray(layer.cartInfo.cartItems) &&
            layer.cartInfo.cartItems.length
        ) {
            return layer.cartInfo.cartItems;
        }

        return Array.isArray(layer.cart) ? layer.cart : [];
    }

    function itemKey(item) {
        if (!item) return '';

        return cleanText(
            item.code || item.sku || item.id || item.priceId || item.guid,
            150
        );
    }

    function copyCartItem(item) {
        var discounts = item && item.discounts ? item.discounts : {};

        return {
            key: itemKey(item),
            product_id: cleanText(item && item.id, 100),
            product_code: cleanText(
                item && (item.code || item.sku),
                100
            ),
            price_id: cleanText(item && item.priceId, 100),
            product_name: cleanText(item && item.name, 250),
            category: cleanText(item && item.category, 200),
            brand: cleanText(item && item.brand, 150),
            variant: cleanText(item && item.variant, 150),
            price: numberValue(
                item && (
                    item.priceWithVat !== null &&
                    typeof item.priceWithVat !== 'undefined'
                        ? item.priceWithVat
                        : item.price
                )
            ),
            quantity: numberValue(item && item.quantity) || 0,
            quantity_discount_used:
                numberValue(discounts.quantityRatio) !== null &&
                numberValue(discounts.quantityRatio) < 1
        };
    }

    function cartMap(layer) {
        var map = {};
        var items = cartItems(layer);
        // v1.4: priceId (pro upsell) doplnime z layer.cart, pokud ho polozky nemaji.
        var priceIdsByCode = {};
        (layer && Array.isArray(layer.cart) ? layer.cart : []).forEach(function (cartItem) {
            var cartCode = cleanText(cartItem && (cartItem.code || cartItem.sku), 100);
            if (cartCode && cartItem.priceId != null) priceIdsByCode[cartCode] = cleanText(cartItem.priceId, 100);
        });

        for (var i = 0; i < items.length; i++) {
            var copied = copyCartItem(items[i]);
            if (!copied.price_id && copied.product_code && priceIdsByCode[copied.product_code]) {
                copied.price_id = priceIdsByCode[copied.product_code];
            }

            if (copied.key) {
                map[copied.key] = copied;
            }
        }

        return map;
    }

    function mapValues(map) {
        var values = [];

        for (var key in map) {
            if (Object.prototype.hasOwnProperty.call(map, key)) {
                values.push(map[key]);
            }
        }

        return values;
    }

    function hasCoupon(coupon) {
        if (Array.isArray(coupon)) return coupon.length > 0;

        if (coupon && typeof coupon === 'object') {
            return Object.keys(coupon).length > 0;
        }

        return Boolean(coupon);
    }

    function cartMetrics(layer, map) {
        var items = mapValues(map || cartMap(layer));
        var itemCount = 0;
        var calculatedValue = 0;
        var hasCalculatedValue = false;
        var itemCodes = [];
        var itemGroups = [];
        var quantityDiscountUsed = false;

        for (var i = 0; i < items.length; i++) {
            var item = items[i];
            itemCount += item.quantity;

            if (item.price !== null) {
                calculatedValue += item.price * item.quantity;
                hasCalculatedValue = true;
            }

            if (item.product_code) {
                itemCodes.push(item.product_code);
            }

            var group = productGroup(
                item.product_name,
                item.category
            );

            if (itemGroups.indexOf(group) === -1) {
                itemGroups.push(group);
            }

            if (item.quantity_discount_used) {
                quantityDiscountUsed = true;
            }
        }

        var cartInfo = layer && layer.cartInfo
            ? layer.cartInfo
            : {};

        var totals = cartInfo.getNoBillingShippingPrice || {};
        var cartValue = numberValue(totals.withVat);

        if (cartValue === null && hasCalculatedValue) {
            cartValue = calculatedValue;
        }

        return {
            cart_value: cartValue,
            value: cartValue,
            items_count: itemCount,
            distinct_items: items.length,
            item_codes: itemCodes,
            product_groups: itemGroups,
            coupon_used: hasCoupon(cartInfo.discountCoupon),
            quantity_discount_used: quantityDiscountUsed,
            free_shipping: Boolean(cartInfo.freeShipping),
            amount_to_free_shipping: numberValue(
                cartInfo.leftToFreeShipping &&
                cartInfo.leftToFreeShipping.priceLeft
            ),
            currency: cleanText(
                layer && layer.currency || 'CZK',
                10
            )
        };
    }

    function cartItemProperties(
        item,
        quantity,
        layer,
        currentMap
    ) {
        var name = cleanText(item.product_name, 250);
        var category = cleanText(item.category, 200);
        var price = numberValue(item.price);
        var metrics = cartMetrics(layer, currentMap);
        var currentItem = currentMap[item.key];

        return {
            product_id: cleanText(item.product_id, 100),
            product_code: cleanText(
                item.product_code || item.key,
                100
            ),
            product_name: name,
            product_group: productGroup(name, category),
            category: category,
            brand: cleanText(item.brand, 150),
            variant: cleanText(item.variant, 150),
            price: price,
            quantity: quantity,
            value: price === null ? null : price * quantity,
            cart_quantity: currentItem
                ? currentItem.quantity
                : 0,
            cart_value: metrics.cart_value,
            items_count: metrics.items_count,
            is_set: isSetProduct(name, category),
            quantity_discount_used: Boolean(
                item.quantity_discount_used
            ),
            currency: metrics.currency
        };
    }

    function captureCartChanges(layer) {
        var currentCart = cartMap(layer);
        var keys = {};
        var key;

        for (key in previousCart) {
            if (
                Object.prototype.hasOwnProperty.call(
                    previousCart,
                    key
                )
            ) {
                keys[key] = true;
            }
        }

        for (key in currentCart) {
            if (
                Object.prototype.hasOwnProperty.call(
                    currentCart,
                    key
                )
            ) {
                keys[key] = true;
            }
        }

        for (key in keys) {
            if (
                !Object.prototype.hasOwnProperty.call(
                    keys,
                    key
                )
            ) {
                continue;
            }

            var before = previousCart[key];
            var after = currentCart[key];
            var beforeQuantity = before ? before.quantity : 0;
            var afterQuantity = after ? after.quantity : 0;
            var difference = afterQuantity - beforeQuantity;

            if (difference > 0 && after) {
                var addedProperties = cartItemProperties(after, difference, layer, currentCart);
                applyUpsellChange(after, difference, addedProperties);
                capture('product added', addedProperties);
            } else if (difference < 0 && before) {
                var removedProperties = cartItemProperties(before, Math.abs(difference), layer, currentCart);
                applyUpsellChange(before, difference, removedProperties);
                capture('product removed', removedProperties);
            }
        }

        previousCart = currentCart;
        reconcileUpsellCart(currentCart);
    }

    function hex32(value) {
        return (
            '00000000' +
            (value >>> 0).toString(16)
        ).slice(-8);
    }

    function hashReference(value) {
        var input =
            'yoga-story-analytics-v1|' +
            cleanText(value, 200);

        var first = 2166136261;
        var second = 5381;

        for (var i = 0; i < input.length; i++) {
            var code = input.charCodeAt(i);

            first ^= code;
            first = Math.imul(first, 16777619);
            second = ((second << 5) + second) ^ code;
        }

        return hex32(first) + hex32(second);
    }

    function orderItem(item) {
        var name = cleanText(item && item.name, 250);
        var category = cleanText(
            item && item.category,
            200
        );

        return {
            product_id: cleanText(item && item.id, 100),
            product_code: cleanText(item && (item.sku || item.code), 100),
            product_name: name,
            product_group: productGroup(name, category),
            category: category,
            variant: cleanText(item && item.variant, 150),
            price: numberValue(item && item.price),
            quantity: numberValue(item && item.quantity) || 0,
            is_set: isSetProduct(name, category)
        };
    }

    function captureOrder(layer) {
        var order = layer && layer.order;
        if (!order) return;

        var sourceItems = Array.isArray(order.content)
            ? order.content
            : [];

        // Pockat na polozky objednavky, pokud se datova vrstva teprve doplnuje.
        // Predcasna udalost by pri deduplikaci zablokovala uplny zaznam.
        if (!sourceItems.length) return;

        var items = [];
        var itemCodes = [];
        var itemNames = [];
        var itemGroups = [];
        var itemCount = 0;

        for (var i = 0; i < sourceItems.length; i++) {
            var item = orderItem(sourceItems[i]);

            items.push(item);
            itemCount += item.quantity;

            if (item.product_code) {
                itemCodes.push(item.product_code);
            }

            if (item.product_name) {
                itemNames.push(item.product_name);
            }

            if (
                itemGroups.indexOf(item.product_group) === -1
            ) {
                itemGroups.push(item.product_group);
            }
        }

        var referenceHash = order.orderNo
            ? hashReference(order.orderNo)
            : '';

        if (referenceHash && sentOrders[referenceHash]) return;
        var upsellItems = upsellOrderItems(items, referenceHash);
        var upsellValue = 0;
        var upsellQuantity = 0;
        var upsellCodes = [];
        var completeUpsellPrices = true;
        upsellItems.forEach(function (item) {
            upsellQuantity += item.quantity;
            if (upsellCodes.indexOf(item.product_code) === -1) upsellCodes.push(item.product_code);
            if (item.value === null) completeUpsellPrices = false;
            else upsellValue += item.value;
        });

        var properties = {
            cart_upsell_purchased: upsellItems.length > 0,
            cart_upsell_codes: upsellCodes,
            cart_upsell_items: upsellItems,
            cart_upsell_quantity: upsellQuantity,
            cart_upsell_value: completeUpsellPrices ? upsellValue : null,
            cart_upsell_attribution: 'same_tab_confirmed_cart_add',
            cart_upsell_persistence: analyticsConsent === 'granted' ? 'consented_session' : 'memory_only',
            cart_upsell_window_hours: 24,
            order_items_available: sourceItems.length > 0,
            revenue: numberValue(order.total),
            value: numberValue(order.total),
            total_without_vat: numberValue(
                order.totalWithoutVat
            ),
            shipping: numberValue(order.shipping),
            tax: numberValue(order.tax),
            items_count: itemCount,
            distinct_items: items.length,
            item_codes: itemCodes,
            item_names: itemNames,
            product_groups: itemGroups,
            items: items,
            coupon_used: Array.isArray(
                order.discountCoupons
            )
                ? order.discountCoupons.length > 0
                : Boolean(order.discountCoupons),
            // v1.3: Shoptet ma udaj o zakaznikovi ve vrstve (layer.customer),
            // ne v objednavce; v1.2 proto posilala vzdy false.
            registered_customer: Boolean(
                (order.customer && order.customer.registered) ||
                (layer.customer && layer.customer.registered)
            ),
            currency: cleanText(
                order.currencyCode ||
                layer.currency ||
                'CZK',
                10
            )
        };

        if (referenceHash) {
            properties.order_reference_hash =
                referenceHash;

            properties.$insert_id =
                'ys_order_' + referenceHash;
        }

        var orderAttribution = orderMarketingProperties(referenceHash);
        Object.keys(orderAttribution).forEach(function (key) { properties[key] = orderAttribution[key]; });
        properties.order_observed_at = new Date().toISOString();

        var captured = capture('order completed', properties);
        if (!captured || !referenceHash) return;
        completedOrder = {
            referenceHash: referenceHash,
            observedAt: properties.order_observed_at,
            attributed: properties.utm_available
        };
        // v1.5: souhrn za kazdou objednavku (jako drivejsi upsell_order),
        // aby slo pocitat podil objednavek s upsellem.
        capture('upsell_order', {
            upsell_provider: UPSELL_PROVIDER,
            upsell_placement: 'cart',
            upsell_added: upsellItems.length > 0,
            upsell_items: upsellCodes,
            upsell_quantity: upsellQuantity,
            upsell_value: completeUpsellPrices ? upsellValue : null,
            order_value: properties.revenue,
            upsell_attribution: 'same_tab_confirmed_cart_add',
            upsell_attribution_persisted: analyticsConsent === 'granted',
            order_reference_hash: referenceHash,
            currency: properties.currency,
            $insert_id: 'ys_upsell_order_summary_' + referenceHash
        });
        upsellItems.forEach(function (item, index) {
            capture('cart upsell purchased', {
                source: 'cart_upsell',
                product_code: item.product_code,
                product_name: item.product_name,
                product_group: item.product_group,
                quantity: item.quantity,
                price: item.price,
                value: item.value,
                currency: properties.currency,
                order_reference_hash: referenceHash,
                attribution: 'same_tab_confirmed_cart_add',
                attribution_window_hours: 24,
                $insert_id: 'ys_upsell_order_' + referenceHash + '_' + index + '_' + item.product_code
            });
        });
        sentOrders[referenceHash] = true;
        if (sourceItems.length) {
            upsellState.lastOrder = {
                referenceHash: referenceHash,
                completedAt: Date.now(),
                items: upsellItems
            };
            // Dalsi objednavka nesmi znovu prevzit predchozi doporuceni.
            upsellState.products = {};
            saveUpsellState();
        }
    }

    function capturePageState(layer) {
        var pageType = cleanText(
            layer && layer.pageType,
            60
        );

        if (
            pageType === 'productDetail' &&
            layer.product
        ) {
            capture(
                'product viewed',
                productProperties(layer.product, layer)
            );
            return;
        }

        if (pageType === 'cart') {
            capture(
                'cart viewed',
                cartMetrics(layer)
            );
            return;
        }

        if (pageType === 'billingAndShipping') {
            capture(
                'checkout started',
                cartMetrics(layer)
            );
            return;
        }

        if (pageType === 'thankYou') {
            captureOrder(layer);
        }
    }

    function start() {
        installDataLayerConsentListener();
        if (initialized) return;

        var layer = getLayer();
        var posthogAvailable =
            window.posthog &&
            typeof window.posthog.capture === 'function';

        if (!layer || !posthogAvailable) {
            initAttempts += 1;

            if (initAttempts <= 40) {
                window.setTimeout(start, 250);
            }

            return;
        }

        initialized = true;
        syncNativeAnalyticsConsent();
        syncPostHogConsent(analyticsConsent);
        previousCart = cartMap(layer);
        if (layer.pageType === 'cart' || layer.pageType === 'billingAndShipping') {
            reconcileUpsellCart(previousCart);
        }
        capturePageState(layer);
    }

    function scheduleCartUpdate() {
        if (!initialized) {
            start();
            return;
        }
        if (updateScheduled) return;
        updateScheduled = true;
        window.setTimeout(function () {
            updateScheduled = false;
            var freshLayer = getLayer();
            if (!freshLayer) return;
            if (freshLayer.pageType === 'thankYou') captureOrder(freshLayer);
            else captureCartChanges(freshLayer);
        }, 0);
    }

    // Zachytavaci faze ulozi puvod kliknuti jeste pred obsluhou tlacitka.
    document.addEventListener('click', rememberUpsellClick, true);
    document.addEventListener('click', onAddonServiceClick, true);
    document.addEventListener('UpsellAddonAddedToCart', onAddonAddedToCart);
    document.addEventListener('UpsellCartRendered', onAddonCartRendered);
    document.addEventListener('UpsellCartServicesRendered', onAddonServicesRendered);
    document.addEventListener('ShoptetDataLayerUpdated', scheduleCartUpdate);
    document.addEventListener('ShoptetCartUpdated', scheduleCartUpdate);

    if (document.readyState === 'loading') {
        document.addEventListener(
            'DOMContentLoaded',
            start
        );
    }

    installDataLayerConsentListener();
    installShoptetConsentCallback();
    if (analyticsConsent === 'granted') refreshMarketingState();
    else if (analyticsConsent === 'denied') removeAttributionStorage();
    start();
})(window, document);
