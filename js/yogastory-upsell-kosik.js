/* ===================================================================
   Yoga Story – upsell v košíku (doprava GLS zdarma od 800 Kč)
   Jeden soubor: logika, vzhled i měření (GA4 přes gtag + dataLayer, PostHog).
   Nastavení (ceny, texty, produkty) je hned níže v CONFIG.
   =================================================================== */
(function () {
  'use strict';

  /* ================= NASTAVENÍ (stačí upravit tady) ================= */
  var CONFIG = {
    freeShippingLimit: 800,   // Kč – od kolika je doprava zdarma
    shippingName: 'GLS',
    maxCards: 2,              // kolik produktů nabídnout najednou
    holdoutPercent: 0,        // % zákazníků, kterým se upsell NEukáže (kontrolní skupina pro měření). 0 = vypnuto

    // Nabízené produkty. url = adresa produktu na webu, price = cena s DPH.
    // when = nabídnout jen tehdy, když je v košíku některý z těchto produktů.
    // extra: true = nabídnout i ve chvíli, kdy už má zákazník dopravu zdarma.
    offers: [
      {
        id: 'jin-rozsirujici',
        url: '/jin-joga-karty-rozsirujici-balicek/',
        name: 'Jin jóga karty – rozšiřující balíček',
        text: '50 nových karet, které navazují na vaše Jin karty',
        price: 590,
        image: 'https://cdn.myshoptet.com/usr/www.yogastory.cz/user/shop/big/342-3_jin-joga-karty-rozsirujici-balicek.jpg?ff=1&x=1024&y=1024&q=90&ts=6ab3a065&sg=7b03195d',
        when: ['/jin-joga-karty-na-uvolneni-a-relax/', '/darkove-baleni-zakladni-jogove-karty-jin-joga-karty/'],
        tag: 'K vašim Jin kartám'
      },
      {
        id: 'palo-santo',
        url: '/palo-santo-drivka-20g/',
        name: 'Palo Santo dřívka',
        text: 'Jemná dřevitá vůně pro klidný začátek praxe',
        price: 125,
        image: 'https://cdn.myshoptet.com/usr/www.yogastory.cz/user/shop/big/336-1_6m6a6841.jpg?ff=1&x=1024&y=1024&q=90&ts=67bdcfd4&sg=7b03195d',
        extra: true
      },
      {
        id: 'plakat-pozdrav-slunci-a',
        url: '/plakat-pozdrav-slunci-a/',
        name: 'Plakát Pozdrav slunci A',
        text: 'Celá sestava na zdi (30 × 40 cm), cvičíte bez listování',
        price: 299,
        image: 'https://cdn.myshoptet.com/usr/www.yogastory.cz/user/shop/big/306_3-plakaty--300--400--mm.png?ff=1&x=1024&y=1024&q=90&ts=67bdcfd4&sg=7b03195d'
      },
      {
        id: 'roll-on-radost',
        url: '/roll-on-s-krystaly-radost/',
        name: 'Roll-on s krystaly Radost',
        text: 'Pomeranč a jojoba, kapka dobré nálady do kapsy',
        price: 340,
        image: 'https://cdn.myshoptet.com/usr/www.yogastory.cz/user/shop/big/400_6m6a6810.jpg?ff=1&x=1024&y=1024&q=90&ts=67bdcfd4&sg=7b03195d'
      }
    ]
  };
  /* ================================================================== */

  var ID = 'ys-upsell';
  var STATE_KEY = 'ys_upsell_state';
  var GROUP_KEY = 'ys_upsell_group';
  var ready = [];          // nabídky s ověřeným priceId a skladem
  var lastViewKey = '';
  var busy = false;

  /* ---------- Shoptet dataLayer ---------- */
  function sh(key) {
    try {
      if (typeof window.getShoptetDataLayer === 'function') return window.getShoptetDataLayer(key);
      var d = (window.dataLayer || [])[0];
      d = d && d.shoptet;
      return key ? d && d[key] : d;
    } catch (e) { return undefined; }
  }
  function num(v) {
    if (v === null || v === undefined || v === '') return null;
    var n = parseFloat(String(v).replace(/[^\d,.\-]/g, '').replace(',', '.'));
    return isNaN(n) ? null : n;
  }
  function kc(n) { return Math.round(n).toLocaleString('cs-CZ') + ' Kč'; }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  /* Kolik chybí do dopravy zdarma (null = nevíme) */
  function limit() {
    var info = sh('cartInfo');
    return (info && num(info.freeShippingFrom)) || CONFIG.freeShippingLimit;
  }
  function getGap() {
    var info = sh('cartInfo');
    var left = info && info.leftToFreeShipping ? num(info.leftToFreeShipping.priceLeft) : null;
    if (left !== null) return Math.max(0, Math.ceil(left));
    if (info && info.freeShipping === true) return 0;
    var totalEl = document.querySelector('[data-testid="recapFullPrice"], .cart-summary .price-final');
    var total = totalEl ? num(totalEl.textContent.replace(/\s/g, '')) : null;
    return total !== null ? Math.max(0, limit() - total) : null;
  }

  /* Co je v košíku – podle priceId z dataLayeru Shoptetu */
  function cartIds() {
    var set = {};
    (sh('cart') || []).forEach(function (i) { if (i && i.priceId != null) set[String(i.priceId)] = true; });
    return set;
  }

  /* ---------- Měření: GA4 + dataLayer + PostHog ---------- */
  function group() {
    try {
      var g = localStorage.getItem(GROUP_KEY);
      if (!g) { g = Math.random() * 100 < CONFIG.holdoutPercent ? 'control' : 'test'; localStorage.setItem(GROUP_KEY, g); }
      return g;
    } catch (e) { return 'test'; }
  }
  function track(name, params) {
    var p = { upsell_placement: 'cart', upsell_group: group() };
    for (var k in params) p[k] = params[k];
    try { (window.dataLayer = window.dataLayer || []).push(Object.assign({ event: name }, p)); } catch (e) {}
    try { if (typeof window.gtag === 'function') window.gtag('event', name, p); } catch (e) {}
    sendPosthog(name, p, 0);
  }
  function sendPosthog(name, p, tries) {
    if (window.posthog && typeof window.posthog.capture === 'function') { try { window.posthog.capture(name, p); } catch (e) {} return; }
    if (tries < 20) setTimeout(function () { sendPosthog(name, p, tries + 1); }, 250);
  }

  /* Stav pro vyhodnocení po objednávce */
  function readState() { try { return JSON.parse(localStorage.getItem(STATE_KEY)) || null; } catch (e) { return null; } }
  function saveState(s) { try { localStorage.setItem(STATE_KEY, JSON.stringify(s)); } catch (e) {} }
  function touchState(addItem) {
    var s = readState() || { items: [], value: 0 };
    s.group = group(); s.ts = Date.now();
    if (addItem && s.items.indexOf(addItem.id) < 0) { s.items.push(addItem.id); s.value += addItem.price; }
    saveState(s);
  }

  /* ---------- Ověření produktu (priceId + sklad) ---------- */
  function resolve(url) {
    var key = 'ys_up_' + url;
    try {
      var c = JSON.parse(sessionStorage.getItem(key));
      if (c && Date.now() - c.t < 30 * 60 * 1000) return Promise.resolve(c);
    } catch (e) {}
    return fetch(url, { credentials: 'same-origin' })
      .then(function (r) { if (!r.ok) throw 0; return r.text(); })
      .then(function (html) {
        var doc = new DOMParser().parseFromString(html, 'text/html');
        var form = doc.querySelector('#product-detail-form') || doc;
        var pid = form.querySelector('input[name="priceId"]');
        var av = doc.querySelector('[data-micro-availability], [itemprop="availability"]');
        var avs = av ? (av.getAttribute('data-micro-availability') || av.getAttribute('href') || av.getAttribute('content') || '') : '';
        var res = { t: Date.now(), priceId: pid && pid.value ? String(pid.value) : null, inStock: !/OutOfStock|SoldOut|Discontinued/i.test(avs) };
        try { sessionStorage.setItem(key, JSON.stringify(res)); } catch (e) {}
        return res;
      })
      .catch(function () { return { priceId: null, inStock: false }; });
  }
  function loadOffer(o) {
    var jobs = [resolve(o.url)].concat((o.when || []).map(resolve));
    return Promise.all(jobs).then(function (r) {
      if (!r[0].priceId || !r[0].inStock) return null;
      var whenIds = r.slice(1).map(function (x) { return x.priceId; }).filter(Boolean);
      return Object.assign({}, o, { priceId: r[0].priceId, whenIds: whenIds });
    });
  }

  /* ---------- Výběr nabídky ---------- */
  function pick(gap, inCart) {
    var avail = ready.filter(function (o) { return !inCart(o.priceId); });
    var out = [];
    avail.forEach(function (o) {
      if (o.when && o.whenIds.some(inCart)) out.push({ o: o, reason: 'cross_sell' });
    });
    var rest = avail.filter(function (o) { return !o.when; });
    if (gap === 0) {
      rest.filter(function (o) { return o.extra; }).forEach(function (o) { out.push({ o: o, reason: 'extra' }); });
      return out.slice(0, 1);
    }
    if (gap === null) {
      rest.sort(function (a, b) { return a.price - b.price; }).forEach(function (o) { out.push({ o: o, reason: 'suggestion' }); });
    } else {
      var cover = rest.filter(function (o) { return o.price >= gap; }).sort(function (a, b) { return a.price - b.price; });
      var under = rest.filter(function (o) { return o.price < gap; }).sort(function (a, b) { return b.price - a.price; });
      cover.concat(under).forEach(function (o) { out.push({ o: o, reason: o.price >= gap ? 'free_shipping' : 'toward_free_shipping' }); });
    }
    return out.slice(0, CONFIG.maxCards);
  }

  /* ---------- Vykreslení ---------- */
  function headline(gap) {
    if (gap === null) return { html: 'Mohlo by se vám hodit', bar: null };
    if (gap === 0) return { html: 'Doprava ' + CONFIG.shippingName + ' zdarma je vaše ✓ Něco malého navíc?', bar: 100 };
    var pct = Math.min(100, Math.max(4, (1 - gap / limit()) * 100));
    return { html: 'Už jen <b>' + kc(gap) + '</b> a máte dopravu ' + CONFIG.shippingName + ' zdarma', bar: pct };
  }
  function tagFor(p, gap) {
    if (p.reason === 'cross_sell') return p.o.tag || '';
    if (gap && p.o.price >= gap) return '+ doprava zdarma';
    if (p.reason === 'extra') return 'Malá radost navíc';
    return '';
  }

  function render() {
    if (busy) return;
    var old = document.getElementById(ID);
    var cart = sh('cart') || [];
    if (!cart.length || !ready.length) { if (old) old.remove(); return; }

    var gap = getGap();
    var ids = cartIds();
    var inCart = function (id) { return !!ids[String(id)]; };
    var picks = pick(gap, inCart);
    if (!picks.length) { if (old) old.remove(); return; }

    var h = headline(gap);
    var el = document.createElement('section');
    el.id = ID;
    el.setAttribute('aria-label', 'Doporučujeme k objednávce');
    el.innerHTML =
      '<p class="ys-head">' + h.html + '</p>' +
      (h.bar !== null ? '<div class="ys-bar' + (h.bar >= 100 ? ' ys-full' : '') + '"><i style="width:' + (old ? h.bar : 0) + '%"></i></div>' : '') +
      '<div class="ys-cards">' + picks.map(function (p, i) {
        var tag = tagFor(p, gap);
        return '<div class="ys-card">' +
          '<img class="ys-img" src="' + esc(p.o.image) + '" alt="" loading="lazy">' +
          '<div class="ys-info">' + (tag ? '<span class="ys-tag">' + esc(tag) + '</span>' : '') +
          '<p class="ys-name">' + esc(p.o.name) + '</p><p class="ys-desc">' + esc(p.o.text) + '</p></div>' +
          // data-ys-price-id: podle něj měřicí skript PostHogu pozná přidání z upsellu
          '<button type="button" class="ys-btn" data-i="' + i + '" data-ys-price-id="' + esc(p.o.priceId) + '" data-ys-offer="' + esc(p.o.id) + '">Přidat za ' + kc(p.o.price) + '</button></div>';
      }).join('') + '</div>';

    Array.prototype.forEach.call(el.querySelectorAll('.ys-btn'), function (btn) {
      btn.addEventListener('click', function () { add(picks[+btn.getAttribute('data-i')], btn, gap); });
    });

    if (old) old.replaceWith(el); else if (!mount(el)) return;
    if (h.bar !== null) requestAnimationFrame(function () { requestAnimationFrame(function () { var b = el.querySelector('.ys-bar i'); if (b) b.style.width = h.bar + '%'; }); });

    var viewKey = picks.map(function (p) { return p.o.id; }).join(',');
    if (viewKey !== lastViewKey) {
      lastViewKey = viewKey;
      touchState();
      track('upsell_view', {
        upsell_items: viewKey,
        upsell_count: picks.length,
        gap_to_free_shipping: gap,
        has_free_shipping: gap === 0
      });
    }
  }

  function mount(el) {
    var anchor = document.querySelector('.cart-table, #cart-wrapper table');
    if (!anchor) { var row = document.querySelector('[data-micro="cartItem"]'); anchor = row && (row.closest('table') || row.parentNode); }
    if (anchor && anchor.parentNode) { anchor.parentNode.insertBefore(el, anchor.nextSibling); return true; }
    var c = document.querySelector('#content, main, .content');
    if (c) { c.appendChild(el); return true; }
    return false;
  }

  /* ---------- Přidání do košíku ---------- */
  function add(p, btn, gapBefore) {
    if (busy) return;
    busy = true;
    Array.prototype.forEach.call(document.querySelectorAll('#' + ID + ' .ys-btn'), function (b) { b.disabled = true; });
    btn.textContent = 'Přidávám…';

    var finished = false;
    function finish(confirmed) {
      if (finished) return;
      finished = true;
      ['ShoptetCartUpdated', 'ShoptetDataLayerUpdated'].forEach(function (e) { document.removeEventListener(e, onUpdate); });
      touchState(p.o);
      track('upsell_add', {
        item_id: p.o.id,
        item_name: p.o.name,
        item_price: p.o.price,
        value: p.o.price,
        currency: 'CZK',
        upsell_reason: p.reason,
        gap_to_free_shipping: gapBefore,
        reached_free_shipping: gapBefore !== null && gapBefore > 0 && p.o.price >= gapBefore,
        upsell_confirmed: confirmed
      });
      btn.classList.add('ys-done');
      btn.textContent = 'Přidáno ✓';
      setTimeout(function () {
        busy = false;
        // Shoptet košík překreslí sám. Jen když se nic nepotvrdilo, obnovíme stránku.
        if (!confirmed && !cartIds()[p.o.priceId]) { location.reload(); return; }
        render();
      }, 900);
    }
    function onUpdate() { finish(true); }
    ['ShoptetCartUpdated', 'ShoptetDataLayerUpdated'].forEach(function (e) { document.addEventListener(e, onUpdate); });

    try {
      window.shoptet.cartShared.addToCart({ priceId: p.o.priceId, amount: 1 }, true);
    } catch (e) {
      ['ShoptetCartUpdated', 'ShoptetDataLayerUpdated'].forEach(function (ev) { document.removeEventListener(ev, onUpdate); });
      track('upsell_add_error', { item_id: p.o.id });
      busy = false;
      btn.textContent = 'Zkuste to znovu';
      Array.prototype.forEach.call(document.querySelectorAll('#' + ID + ' .ys-btn'), function (b) { b.disabled = false; });
      return;
    }
    setTimeout(function () { finish(false); }, 6000);
  }

  /* ---------- Děkovací stránka: vyhodnocení objednávky ---------- */
  function thankYou() {
    var s = readState();
    if (!s || !s.ts || Date.now() - s.ts > 3 * 24 * 3600 * 1000) return;
    var o = sh('order') || {};
    var total = num(o.total !== undefined ? o.total : (o.totalWithVat !== undefined ? o.totalWithVat : o.revenue));
    track('upsell_order', {
      upsell_group: s.group || group(),
      upsell_added: s.items.length > 0,
      upsell_items: s.items.join(','),
      upsell_value: s.value,
      order_value: total
    });
    try { localStorage.removeItem(STATE_KEY); } catch (e) {}
  }


  /* ---------- Styly (vloží se samy) ---------- */
  function injectCss() {
    if (document.getElementById('ys-upsell-css')) return;
    var s = document.createElement('style');
    s.id = 'ys-upsell-css';
    s.textContent = "#ys-upsell{--ys-accent:#3F8175;--ys-accent-dark:#33695F;--ys-ok:#33695F;--ys-bg:#F7EFE6;--ys-line:#EADFD2;--ys-text:#101721;--ys-muted:#5A6170;--ys-gold:#FBE3B8;margin:24px 0;padding:20px 20px 16px;background:var(--ys-bg);border:1px solid var(--ys-line);border-radius:16px;color:var(--ys-text);font:inherit;line-height:1.45;clear:both}#ys-upsell *{box-sizing:border-box}#ys-upsell .ys-head{font-family:\"Source Serif 4\",Georgia,serif;font-size:18px;font-weight:700;margin:0 0 10px}#ys-upsell .ys-head b{color:var(--ys-accent-dark);white-space:nowrap}#ys-upsell .ys-bar{height:8px;background:#fff;border:1px solid var(--ys-line);border-radius:99px;overflow:hidden;margin:0 0 16px}#ys-upsell .ys-bar i{display:block;height:100%;background:var(--ys-accent);border-radius:99px;transition:width .7s ease}#ys-upsell .ys-bar.ys-full i{background:var(--ys-ok)}#ys-upsell .ys-cards{display:grid;gap:10px}#ys-upsell .ys-card{display:flex;align-items:center;gap:14px;background:#fff;border:1px solid var(--ys-line);border-radius:12px;padding:12px}#ys-upsell .ys-img{width:76px;height:76px;flex:0 0 76px;border-radius:10px;object-fit:cover;background:var(--ys-bg)}#ys-upsell .ys-info{flex:1;min-width:0}#ys-upsell .ys-tag{display:inline-block;white-space:nowrap;font-size:12px;font-weight:600;color:var(--ys-text);background:var(--ys-gold);border-radius:99px;padding:2px 10px;margin:0 0 4px}#ys-upsell .ys-name{font-weight:600;font-size:15px;margin:0;color:var(--ys-text)}#ys-upsell .ys-desc{font-size:13.5px;color:var(--ys-muted);margin:2px 0 0}#ys-upsell .ys-btn{flex:0 0 auto;border:0;border-radius:99px;background:var(--ys-accent);color:#fff;font:inherit;font-weight:600;font-size:14px;padding:12px 20px;cursor:pointer;white-space:nowrap;transition:background .2s,transform .1s}#ys-upsell .ys-btn:hover{background:var(--ys-accent-dark)}#ys-upsell .ys-btn:active{transform:scale(.97)}#ys-upsell .ys-btn[disabled]{cursor:default;opacity:.85}#ys-upsell .ys-btn.ys-done{background:var(--ys-ok);opacity:1}@media (max-width:560px){#ys-upsell{padding:16px 14px 12px}#ys-upsell .ys-card{flex-wrap:wrap}#ys-upsell .ys-img{width:64px;height:64px;flex-basis:64px}#ys-upsell .ys-btn{width:100%;margin-top:2px}}";
    (document.head || document.documentElement).appendChild(s);
  }

  /* ---------- Start ---------- */
  function init() {
    var type = sh('pageType');
    if (type === 'thankYou') return thankYou();
    if (type !== 'cart') return;
    injectCss();

    try { if (window.posthog && window.posthog.register) window.posthog.register({ upsell_group: group() }); } catch (e) {}

    if (group() === 'control') {
      touchState();
      track('upsell_view', { upsell_items: '', upsell_count: 0, gap_to_free_shipping: getGap(), holdout: true });
      return;
    }

    Promise.all(CONFIG.offers.map(loadOffer)).then(function (list) {
      ready = list.filter(Boolean);
      render();
      var t;
      var rerender = function () { clearTimeout(t); t = setTimeout(render, 250); };
      ['ShoptetCartUpdated', 'ShoptetDataLayerUpdated', 'ShoptetDOMCartContentLoaded'].forEach(function (e) { document.addEventListener(e, rerender); });
      // Shoptet občas překreslí obsah košíku – vrátíme blok zpět.
      new MutationObserver(function () { if (!busy && !document.getElementById(ID)) rerender(); })
        .observe(document.body, { childList: true, subtree: true });
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
