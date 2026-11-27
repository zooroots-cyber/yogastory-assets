/* ===================================================================
   Yoga Story – akce DVOJBALIK v3.2 (25. 11. 2026)
   Nahrazuje v3.1 (stejný soubor, stačí přepsat a zvýšit ?v= v odkazu).

   Co dělá:
   1. Lišta nahoře: akce + kód ke zkopírování (mimo košík a pokladnu).
   2. Výpis produktů: pod názvem balení řádek „S kódem DVOJBALIK 1 020 Kč“.
      Ostatní karty ve stejném výpisu dostanou neviditelnou rezervu stejné výšky,
      takže tlačítka zůstanou v řadě. Karusely (slider na hlavní stránce) se nemění.
   3. Detail balení: pod tlačítkem do košíku jeden tichý řádek s cenou po slevě
      a kódem ke zkopírování.
   4. Detail samostatných karet: pod tlačítkem do košíku jeden tichý řádek
      s odkazem na JEDNU navazující sadu (žádný box, žádný výčet obou sad).
   5. Košík: když je v něm balení a kód chybí, jedno tlačítko „Uplatnit slevu“.
      Vyplní a odešle původní formulář Shoptetu (i s CSRF ochranou).

   Novinka v3.2: řádky na detailu se vkládají až do bloku .buy-box, který
   šablona Merkur vytváří po načtení stránky. Dřív to závodilo se šablonou
   a box se podle rychlosti načtení objevil nad cenou, nebo pod tlačítkem.

   Měření: PostHog + GA4 (gtag) + dataLayer.
   =================================================================== */
(function () {
  'use strict';

  if (window.YogaStoryDvojbalikV32) return;
  window.YogaStoryDvojbalikV32 = true;

  /* ================= NASTAVENÍ ================= */
  var CFG = {
    enabled: true,
    code: 'DVOJBALIK',
    discount: 100,
    collectionUrl: '/tipy-na-darek/',

    // Výhodná balení. productId = ID produktu v Shoptetu, priceId = položka v košíku.
    bundles: [
      { productId: 476, priceId: 716, name: 'Jógové karty + Jin jóga karty',
        url: '/darkove-baleni-zakladni-jogove-karty-jin-joga-karty/' },
      { productId: 483, priceId: 723, name: 'Jógové karty + Jógový deník',
        url: '/vyhodne-baleni-jogove-karty-jogovy-denik/' }
    ],

    // Detail samostatného produktu → jedna nabízená sada.
    // bundle = pořadí v seznamu výše, ask = otázka před odkazem.
    // Jógový deník záměrně bez nabídky.
    singles: {
      88:  { bundle: 0, ask: 'Chcete i Jin jóga karty?' },
      339: { bundle: 0, ask: 'Chcete i základní Jógové karty?' }
    }
  };
  /* ============================================= */

  var PROMO = 'ys-dvojbalik-v3.2';

  /* ---------- Pomocníci ---------- */
  function sh(key) {
    try { return typeof window.getShoptetDataLayer === 'function' ? window.getShoptetDataLayer(key) : undefined; }
    catch (e) { return undefined; }
  }
  function kc(n) { return Math.round(n).toLocaleString('cs-CZ') + ' Kč'; }
  function num(v) {
    if (v === null || v === undefined) return null;
    var n = parseFloat(String(v).replace(/\s| /g, '').replace(/[^\d,.]/g, '').replace(',', '.'));
    return isNaN(n) ? null : n;
  }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function bundleBy(key, val) {
    for (var i = 0; i < CFG.bundles.length; i++) if (String(CFG.bundles[i][key]) === String(val)) return CFG.bundles[i];
    return null;
  }
  function isCheckout() { return /^\/(kosik|objednavka|order|action|checkout|cart)(\/|$)/i.test(location.pathname); }

  function track(name, props) {
    var p = { promotion: PROMO, coupon: CFG.code };
    for (var k in props) p[k] = props[k];
    try { if (window.posthog && typeof window.posthog.capture === 'function') window.posthog.capture(name, p); } catch (e) {}
    try { if (typeof window.gtag === 'function') window.gtag('event', name, p); } catch (e) {}
    try { (window.dataLayer = window.dataLayer || []).push(Object.assign({ event: name }, p)); } catch (e) {}
  }

  function copyCode(btn, placement) {
    var label = btn.textContent;
    function ok() {
      btn.textContent = 'Zkopírováno ✓';
      track('promo_code_copied', { placement: placement });
      setTimeout(function () { btn.textContent = label; }, 1600);
    }
    function fallback() {
      var t = el('textarea'); t.value = CFG.code;
      t.setAttribute('readonly', '');
      t.style.cssText = 'position:fixed;top:0;left:-9999px;opacity:0';
      document.body.appendChild(t);
      try { t.focus({ preventScroll: true }); } catch (e) {}
      t.select();
      var done = false; try { done = document.execCommand('copy'); } catch (e) {}
      t.remove();
      if (done) ok(); else window.prompt('Zkopírujte slevový kód:', CFG.code);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(CFG.code).then(ok, fallback);
    else fallback();
  }

  /* ---------- Umístění na detailu produktu ----------
     Šablona Merkur po načtení přesune cenu a tlačítko do nového .buy-box.
     Řádek proto vkládáme až do něj (na konec, přes celou šířku).
     Když .buy-box do 3 s nevznikne (jiná šablona), vložíme ho za .add-to-cart. */
  function buyBox() { return document.querySelector('.p-info-wrapper .buy-box'); }
  function placeOnDetail(node) {
    var tries = 0;
    (function attempt() {
      var box = buyBox();
      if (box) { box.appendChild(node); return; }
      if (++tries < 30) { setTimeout(attempt, 100); return; }
      var ac = document.querySelector('.p-detail .add-to-cart') || document.querySelector('.add-to-cart');
      if (!ac) return;
      ac.insertAdjacentElement('afterend', node);
      // Kdyby šablona .buy-box vytvořila ještě později, řádek do něj přesuneme.
      window.addEventListener('load', function () {
        var b = buyBox();
        if (b && !b.contains(node)) b.appendChild(node);
      }, { once: true });
    })();
  }

  /* ---------- 1. Lišta ---------- */
  function topBar() {
    if (isCheckout() || document.querySelector('.ys-dv-bar')) return;
    var bar = el('aside', 'ys-dv-bar');
    bar.setAttribute('aria-label', 'Akce na výhodná balení');
    var inner = el('div', 'ys-dv-bar__in');
    var link = el('a', 'ys-dv-bar__msg');
    link.href = CFG.collectionUrl;
    link.appendChild(el('span', 'ys-dv-bar__d', 'Výhodná balení teď o dalších 100 Kč levněji s kódem'));
    link.appendChild(el('span', 'ys-dv-bar__m', 'Balení o 100 Kč levněji s kódem'));
    link.addEventListener('click', function () { track('promo_bundle_clicked', { placement: 'top_bar' }); });
    var btn = el('button', 'ys-dv-bar__code', CFG.code);
    btn.type = 'button';
    btn.title = 'Zkopírovat kód';
    btn.addEventListener('click', function () { copyCode(btn, 'top_bar'); });
    inner.appendChild(link); inner.appendChild(btn); bar.appendChild(inner);
    document.body.insertBefore(bar, document.body.firstChild);
    track('promo_bar_shown', { placement: 'top_bar' });
  }

  /* ---------- 2. Řádek pod názvem ve výpisu ---------- */
  var notesShown = 0;
  function cardPrice(card) {
    var offer = card.querySelector('[data-micro="offer"][data-micro-price]');
    if (offer) return num(offer.getAttribute('data-micro-price'));
    var fin = card.querySelector('.price-final');
    return fin ? num(fin.textContent) : null;
  }
  function noteEl(price) {
    var n = el('div', 'ys-dv-under');
    var lab = el('span', 'ys-dv-under__label');
    lab.appendChild(document.createTextNode('S kódem '));
    lab.appendChild(el('b', '', CFG.code));
    n.appendChild(lab);
    n.appendChild(el('strong', 'ys-dv-under__price', price ? kc(price) : '0 Kč'));
    return n;
  }
  function listingNotes() {
    var added = 0;
    Array.prototype.forEach.call(document.querySelectorAll('.products-block'), function (block) {
      if (block.classList.contains('slick-slider') || block.closest('.slick-slider')) return;
      var cards = block.querySelectorAll('.p[data-micro-product-id]');
      var any = Array.prototype.some.call(cards, function (c) { return bundleBy('productId', c.getAttribute('data-micro-product-id')); });
      if (!any) return;
      Array.prototype.forEach.call(cards, function (card) {
        if (card.querySelector('.ys-dv-under')) return;
        var anchor = card.querySelector('.p-in-in') || card.querySelector('.name');
        if (!anchor) return;
        var b = bundleBy('productId', card.getAttribute('data-micro-product-id'));
        var price = b ? cardPrice(card) : null;
        var note;
        if (b && price && price > CFG.discount) {
          note = noteEl(price - CFG.discount);
          added++;
        } else {
          note = noteEl(null);            // neviditelná rezerva, aby karty v řadě lícovaly
          note.classList.add('is-spacer');
          note.setAttribute('aria-hidden', 'true');
        }
        anchor.insertAdjacentElement('afterend', note);
      });
    });
    if (added) { notesShown += added; track('promo_card_offer_shown', { placement: 'listing', count: notesShown }); }
  }

  /* ---------- 3. Detail balení: cena s kódem ---------- */
  function bundleDetail() {
    var product = sh('product');
    var b = product && bundleBy('productId', product.id);
    if (!b || document.querySelector('.ys-dv-line')) return;
    var price = num(product.priceWithVat);
    if (!price || price <= CFG.discount) return;

    var line = el('div', 'ys-dv-line');
    var txt = el('span', 'ys-dv-line__text');
    txt.appendChild(document.createTextNode('S kódem zaplatíte '));
    txt.appendChild(el('strong', '', kc(price - CFG.discount)));
    var code = el('button', 'ys-dv-line__code', CFG.code);
    code.type = 'button';
    code.title = 'Zkopírovat kód, v košíku ho uplatníte jedním tlačítkem';
    code.addEventListener('click', function () { copyCode(code, 'product_detail'); });
    line.appendChild(txt); line.appendChild(code);

    placeOnDetail(line);
    track('promo_detail_offer_shown', { placement: 'product_detail', product_id: b.productId, price: price, discounted: price - CFG.discount });
  }

  /* ---------- 4. Detail samostatného produktu: jedna sada ---------- */
  function bundleInfo(b) {
    var key = 'ys_dv_' + b.productId;
    try {
      var c = JSON.parse(sessionStorage.getItem(key));
      if (c && Date.now() - c.t < 30 * 60 * 1000) return Promise.resolve(c);
    } catch (e) {}
    return fetch(b.url, { credentials: 'same-origin' })
      .then(function (r) { if (!r.ok) throw 0; return r.text(); })
      .then(function (html) {
        var d = new DOMParser().parseFromString(html, 'text/html');
        // Cena hlavního produktu (ne souvisejících produktů na stránce).
        var pw = d.querySelector('.p-final-price-wrapper');
        var fin = pw && pw.querySelector('.price-final');
        var av = d.querySelector('.availability-value');
        var res = {
          t: Date.now(),
          price: fin ? num(fin.textContent) : null,
          inStock: !!d.querySelector('#product-detail-form') && !/vyprod|není skladem|nedostupn/i.test(av ? av.textContent : '')
        };
        try { sessionStorage.setItem(key, JSON.stringify(res)); } catch (e) {}
        return res;
      })
      .catch(function () { return { price: null }; });
  }

  function singleHint() {
    var product = sh('product');
    var cfg = product && CFG.singles[product.id];
    var b = cfg && CFG.bundles[cfg.bundle];
    if (!b || document.querySelector('.ys-dv-line')) return;

    bundleInfo(b).then(function (info) {
      if (!info.price || !info.inStock || info.price <= CFG.discount) return;
      if (document.querySelector('.ys-dv-line')) return;

      var line = el('a', 'ys-dv-line ys-dv-line--link');
      line.href = b.url;
      var txt = el('span', 'ys-dv-line__text');
      txt.appendChild(document.createTextNode(cfg.ask + ' '));
      txt.appendChild(el('strong', '', 'Sada za ' + kc(info.price - CFG.discount)));
      txt.appendChild(document.createTextNode(' s kódem '));
      // Kód a šipka se nerozdělí, takže šipka na mobilu neodskočí na samostatný řádek.
      var end = el('span', 'ys-dv-line__end', CFG.code + ' ');
      end.appendChild(el('span', 'ys-dv-line__arrow', '→'));
      txt.appendChild(end);
      line.appendChild(txt);
      line.addEventListener('click', function () {
        track('promo_related_clicked', { placement: 'product_detail', from_product_id: product.id, product_id: b.productId });
      });

      placeOnDetail(line);
      track('promo_related_hint_shown', { placement: 'product_detail', product_id: product.id, bundle_id: b.productId });
    });
  }

  /* ---------- 5. Košík: uplatnit kód jedním klikem ---------- */
  function activeCoupon() {
    var info = sh('cartInfo');
    var c = info && info.discountCoupon;
    if (Array.isArray(c)) c = c[0];
    return c && c.code ? String(c.code) : null;
  }
  function bundleInCart() {
    var cart = sh('cart') || [];
    for (var i = 0; i < cart.length; i++) if (cart[i] && bundleBy('priceId', cart[i].priceId)) return bundleBy('priceId', cart[i].priceId);
    return null;
  }
  var nudgeShown = false, applying = false;
  function cartNudge() {
    if (applying) return;
    var old = document.querySelector('.ys-dv-cart');
    var b = bundleInCart();
    var form = document.querySelector('form[action*="addDiscountCoupon"]');
    if (!b || activeCoupon() || !form) { if (old) old.remove(); return; }
    if (old) return;

    var box = el('div', 'ys-dv-cart');
    var txt = el('p', 'ys-dv-cart__text');
    txt.appendChild(document.createTextNode('Máte v košíku výhodné balení. S kódem '));
    txt.appendChild(el('b', '', CFG.code));
    txt.appendChild(document.createTextNode(' ušetříte dalších ' + kc(CFG.discount) + '.'));
    var btn = el('button', 'ys-dv-cart__btn', 'Uplatnit slevu ' + kc(CFG.discount));
    btn.type = 'button';
    var msg = el('p', 'ys-dv-cart__msg');
    msg.setAttribute('role', 'status');
    btn.addEventListener('click', function () { applyCoupon(btn, msg, b); });
    box.appendChild(txt); box.appendChild(btn); box.appendChild(msg);

    var place = form.closest('.discount-coupon') || form.parentNode;
    place.parentNode.insertBefore(box, place);
    if (!nudgeShown) { nudgeShown = true; track('promo_cart_nudge_shown', { placement: 'cart', product_id: b.productId }); }
  }

  function applyCoupon(btn, msg, b) {
    var form = document.querySelector('form[action*="addDiscountCoupon"]');
    var input = form && form.querySelector('input[name="discountCouponCode"]');
    var submit = form && form.querySelector('button[type="submit"], input[type="submit"]');
    track('promo_coupon_apply_clicked', { placement: 'cart', product_id: b.productId });
    var settled = false;
    function check() {
      if (activeCoupon() && activeCoupon().toUpperCase() === CFG.code.toUpperCase()) success();
    }
    function cleanup() { document.removeEventListener('ShoptetDataLayerUpdated', check); }
    function success() {
      if (settled) return; settled = true; cleanup();
      track('promo_coupon_verified', { placement: 'cart', product_id: b.productId });
      btn.textContent = 'Sleva uplatněna ✓';
      btn.classList.add('is-done');
      setTimeout(function () { applying = false; var x = document.querySelector('.ys-dv-cart'); if (x) x.remove(); }, 2500);
    }
    function fail(reason) {
      if (settled) return; settled = true; cleanup();
      applying = false;
      track('promo_coupon_unverified', { placement: 'cart', product_id: b.productId, reason: reason });
      btn.disabled = false;
      btn.textContent = 'Uplatnit slevu ' + kc(CFG.discount);
      msg.textContent = 'Kód se nepodařilo uplatnit automaticky. Je předvyplněný v poli pro kupón níže, stačí kliknout na Přidat.';
      if (input) { input.value = CFG.code; input.focus(); }
    }
    if (!input || !submit) return fail('form_missing');

    applying = true;
    btn.disabled = true;
    btn.textContent = 'Uplatňuji…';
    document.addEventListener('ShoptetDataLayerUpdated', check);
    input.value = CFG.code;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    submit.click();
    setTimeout(function () { check(); if (!settled) fail('timeout'); }, 8000);
  }

  /* ---------- Styly ---------- */
  function css() {
    if (document.getElementById('ys-dv-css-32')) return;
    var s = el('style'); s.id = 'ys-dv-css-32';
    s.textContent = [
      ':root{--ysd-emerald:#3F8175;--ysd-emerald-dark:#33695F;--ysd-linen:#F7EFE6;--ysd-line:#EADFD2;--ysd-ink:#101721;--ysd-muted:#5A6170}',
      '.ys-dv-bar,.ys-dv-bar *,.ys-dv-line,.ys-dv-line *,.ys-dv-cart,.ys-dv-cart *{box-sizing:border-box}',
      /* lišta */
      '.ys-dv-bar{position:relative;z-index:9;background:var(--ysd-emerald);color:#fff;font-size:13.5px;line-height:1.35}',
      '.ys-dv-bar__in{max-width:1360px;min-height:40px;margin:0 auto;padding:6px 14px;display:flex;align-items:center;justify-content:center;gap:10px}',
      '.ys-dv-bar__msg{color:#fff!important;text-decoration:none!important;white-space:nowrap}',
      '.ys-dv-bar__msg:hover{text-decoration:underline!important;text-underline-offset:3px}',
      '.ys-dv-bar__m{display:none}',
      '.ys-dv-bar__code{flex:0 0 auto;border:1px dashed rgba(255,255,255,.85);border-radius:6px;background:rgba(255,255,255,.12);color:#fff;font:inherit;font-weight:700;letter-spacing:.06em;padding:4px 10px;cursor:pointer}',
      '.ys-dv-bar__code:hover{background:rgba(255,255,255,.22)}',
      /* výpis */
      '.ys-dv-under{display:flex;flex-wrap:wrap;align-items:baseline;gap:0 6px;margin:4px 0 6px;min-height:20px;font-size:13px;line-height:1.5;color:var(--ysd-ink)}',
      '.ys-dv-under__label b{color:var(--ysd-emerald-dark);letter-spacing:.03em}',
      '.ys-dv-under__price{color:var(--ysd-emerald-dark);font-size:14px;font-weight:700;white-space:nowrap}',
      '.ys-dv-under.is-spacer{visibility:hidden}',
      /* detail: jeden tichý řádek pod tlačítkem (balení i samostatné karty) */
      '.ys-dv-line{flex:1 1 100%;width:100%;display:flex;align-items:center;justify-content:space-between;gap:6px 12px;flex-wrap:wrap;margin:14px 0 0;padding:12px 0 0;border-top:1px solid var(--ysd-line);font-size:14px;line-height:1.45;color:var(--ysd-muted)}',
      '.ys-dv-line strong{color:var(--ysd-emerald-dark);font-weight:700;white-space:nowrap}',
      'a.ys-dv-line{display:block;color:var(--ysd-muted)!important;text-decoration:none!important}',
      'a.ys-dv-line:hover .ys-dv-line__text{text-decoration:underline;text-underline-offset:3px}',
      '.ys-dv-line__end{white-space:nowrap}',
      '.ys-dv-line__arrow{display:inline-block;color:var(--ysd-emerald-dark);font-weight:700;transition:transform .2s}',
      'a.ys-dv-line:hover .ys-dv-line__arrow{transform:translateX(3px)}',
      '.ys-dv-line__code{flex:0 0 auto;border:1px dashed var(--ysd-emerald);border-radius:6px;background:transparent;color:var(--ysd-emerald-dark);font:inherit;font-weight:700;letter-spacing:.06em;padding:3px 10px;cursor:pointer;white-space:nowrap}',
      '.ys-dv-line__code:hover{background:var(--ysd-linen)}',
      /* košík */
      '.ys-dv-cart{display:flex;flex-wrap:wrap;align-items:center;gap:10px 16px;margin:0 0 14px;padding:14px 16px;background:var(--ysd-linen);border:1px solid var(--ysd-line);border-radius:12px;color:var(--ysd-ink)}',
      '.ys-dv-cart__text{flex:1 1 260px;margin:0!important;font-size:15px!important;line-height:1.45!important;color:var(--ysd-ink)!important}',
      '.ys-dv-cart__text b{letter-spacing:.04em}',
      '.ys-dv-cart__btn{flex:0 0 auto;border:0;border-radius:99px;background:var(--ysd-emerald);color:#fff;font:inherit;font-weight:600;font-size:14px;padding:11px 20px;cursor:pointer;white-space:nowrap;transition:background .2s}',
      '.ys-dv-cart__btn:hover{background:var(--ysd-emerald-dark)}',
      '.ys-dv-cart__btn[disabled]{opacity:.85;cursor:default}',
      '.ys-dv-cart__btn.is-done{background:var(--ysd-emerald-dark);opacity:1}',
      '.ys-dv-cart__msg{flex:1 1 100%;margin:0!important;font-size:13px!important;color:#7a4b12!important}',
      '.ys-dv-cart__msg:empty{display:none}',
      '.ys-dv-bar__code:focus-visible,.ys-dv-line__code:focus-visible,a.ys-dv-line:focus-visible,.ys-dv-cart__btn:focus-visible{outline:2px solid #F0B556;outline-offset:2px}',
      '@media(max-width:767px){.ys-dv-bar{font-size:12.5px}.ys-dv-bar__d{display:none}.ys-dv-bar__m{display:inline}.ys-dv-line{font-size:13.5px}.ys-dv-cart__btn{width:100%}}'
    ].join('');
    (document.head || document.documentElement).appendChild(s);
  }

  /* ---------- Start ---------- */
  function init() {
    if (!CFG.enabled) return;
    // Úklid po starších verzích (kdyby zůstaly v cache).
    document.querySelectorAll('.ys-promo-top,.ys-dvojbalik,.ys-dvojbalik-card,.ys-dvojbalik-related,.ys-promo-offer,.ys-dv-hint,.ys-dv-detail').forEach(function (x) { x.remove(); });
    css();

    var type = sh('pageType');
    if (type === 'cart') {
      cartNudge();
      ['ShoptetDOMCartContentLoaded', 'ShoptetDataLayerUpdated'].forEach(function (e) {
        document.addEventListener(e, function () { setTimeout(cartNudge, 150); });
      });
      return;
    }
    if (isCheckout()) return;

    topBar();
    bundleDetail();
    singleHint();
    listingNotes();
    ['ShoptetDOMPageMoreProductsLoaded', 'ShoptetDOMPageContentLoaded'].forEach(function (e) {
      document.addEventListener(e, listingNotes);
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
