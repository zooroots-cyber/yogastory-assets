/* ===================================================================
   Yoga Story – hodnocení produktů v1.0 (1. 12. 2026)

   Co dělá:
   1. Produkt bez hodnocení: na detailu skryje šedé hvězdičky
      a text „Neohodnoceno“. Záložka Hodnocení s formulářem zůstává.
      (Samotné skrytí dělá CSS v yoga-story-custom.css, tady je jen
      záloha pro prohlížeče bez podpory :has.)
   2. Výhodné balení (sada): na detailu i ve výpisu produktů ukáže
      hvězdičky z hodnocení produktů, které balení obsahuje.
      Počítá se vážený průměr podle počtu hodnocení. Vlastní hodnocení
      balení se započítá taky. Na detailu je u počtu dovětek
      „hodnocení produktů v balení“, aby bylo jasné, odkud čísla jsou.
   3. Strukturovaná data (pro Google) se nemění – hvězdičky ve vyhledávání
      dál odpovídají jen vlastním hodnocením produktu.

   Hodnocení produktů se načítá z jejich detailů a ukládá na 6 hodin
   do prohlížeče, aby se stránky nenačítaly při každém zobrazení.
   =================================================================== */
(function () {
  'use strict';

  if (window.YogaStoryHodnoceni) return;
  window.YogaStoryHodnoceni = true;

  /* ================= NASTAVENÍ ================= */
  // Klíč = ID balení v Shoptetu, items = URL produktů v balení.
  var SETS = {
    476: ['/jogove-karty-naucte-se-jogove-pozice/', '/jin-joga-karty-na-uvolneni-a-relax/'],
    483: ['/jogove-karty-naucte-se-jogove-pozice/', '/jogovy-denik-12-mesicu-jogy/']
  };
  var INCLUDE_OWN = true;           // započítat i vlastní hodnocení balení
  var CACHE_KEY = 'ys-hodnoceni-v1';
  var CACHE_TTL = 6 * 60 * 60 * 1000;
  var SET_LABEL = 'hodnocení produktů v balení';
  /* ============================================= */

  /* ---------- Pomocníci ---------- */
  function num(s) {
    if (!s) return null;
    var n = parseFloat(String(s).replace(/[\s ]/g, '').replace(',', '.'));
    return isNaN(n) ? null : n;
  }
  function hasStars(sw) { return !!sw.querySelector('.star-on, .star-half'); }
  function fmt(v) { return v.toFixed(1).replace('.', ','); }
  function plural(n) { return n + ' ' + SET_LABEL; }

  // Hodnocení z bloku .stars-wrapper (detail i výpis).
  function readWrapper(sw) {
    if (!sw || !hasStars(sw)) return { v: 0, c: 0 };
    var v = num(sw.getAttribute('data-micro-rating-value'));
    var c = num(sw.getAttribute('data-micro-rating-count'));
    if (v === null) {
      var sr = sw.querySelector('.sr-only');
      var m = sr && sr.textContent.match(/([\d,\.]+)\s*z\s*5/);
      v = m ? num(m[1]) : null;
    }
    if (c === null) {
      var lb = sw.querySelector('.stars-label');
      var m2 = lb && lb.textContent.match(/(\d[\d\s ]*)\s*hodnocen/);
      c = m2 ? num(m2[1]) : null;
    }
    if (v === null || !c) return { v: 0, c: 0 };
    return { v: v, c: c };
  }

  /* ---------- Cache ---------- */
  function cacheGet() {
    try {
      var o = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
      if (o && Date.now() - o.t < CACHE_TTL) return o.d || {};
    } catch (e) {}
    return {};
  }
  function cacheSet(d) {
    try { localStorage.setItem(CACHE_KEY, JSON.stringify({ t: Date.now(), d: d })); } catch (e) {}
  }

  var pending = {};
  function fetchRating(url) {
    var cache = cacheGet();
    if (cache[url]) return Promise.resolve(cache[url]);
    if (pending[url]) return pending[url];
    pending[url] = fetch(url, { credentials: 'same-origin' })
      .then(function (r) { return r.ok ? r.text() : ''; })
      .then(function (html) {
        var doc = new DOMParser().parseFromString(html, 'text/html');
        var r = readWrapper(doc.querySelector('.p-detail-info .stars-wrapper'));
        var c = cacheGet(); c[url] = r; cacheSet(c);
        return r;
      })
      .catch(function () { return { v: 0, c: 0 }; });
    return pending[url];
  }

  function combine(list) {
    var sum = 0, cnt = 0;
    list.forEach(function (r) { if (r && r.c) { sum += r.v * r.c; cnt += r.c; } });
    return cnt ? { v: sum / cnt, c: cnt } : null;
  }

  function starsHtml(v, withSr) {
    var on = Math.round(v), h = '';
    for (var i = 1; i <= 5; i++) {
      h += '<span class="star ' + (i <= on ? 'star-on' : 'star-off') + '" aria-hidden="true"></span>';
    }
    if (withSr) h += '<span class="sr-only">Průměrné hodnocení produktů v balení je ' + fmt(v) + ' z 5 hvězdiček.</span>';
    return h;
  }

  /* ---------- 1. Detail bez hodnocení (záloha k CSS) ---------- */
  function hideEmpty() {
    var list = document.querySelectorAll('.p-detail-info .stars-wrapper');
    for (var i = 0; i < list.length; i++) {
      var sw = list[i];
      if (!hasStars(sw) && !sw.classList.contains('ys-set-rating')) sw.classList.add('ys-no-rating');
    }
  }

  /* ---------- 2a. Detail balení ---------- */
  function productId() {
    try {
      var dl = window.dataLayer || [];
      for (var i = 0; i < dl.length; i++) {
        if (dl[i] && dl[i].shoptet && dl[i].shoptet.product) return dl[i].shoptet.product.id;
      }
    } catch (e) {}
    return null;
  }

  function renderDetail() {
    var id = productId();
    if (!id || !SETS[id]) return;
    var wrappers = document.querySelectorAll('.p-detail-info .stars-wrapper');
    if (!wrappers.length) return;
    var own = readWrapper(wrappers[0]);

    Promise.all(SETS[id].map(fetchRating)).then(function (items) {
      if (INCLUDE_OWN) items.push(own);
      var r = combine(items);
      if (!r) return;
      for (var i = 0; i < wrappers.length; i++) {
        var sw = wrappers[i];
        var stars = sw.querySelector('.stars');
        var label = sw.querySelector('.stars-label');
        var link = sw.querySelector('.stars-link');
        if (stars) stars.innerHTML = starsHtml(r.v, true);
        if (label) label.innerHTML = '<span>' + plural(r.c) + '</span>';
        // Odkaz „Podrobnosti hodnocení“ vede na vlastní hodnocení balení,
        // takže ho necháme jen tehdy, když balení nějaké má.
        if (link && !own.c) link.style.display = 'none';
        sw.classList.remove('ys-no-rating');
        sw.classList.add('ys-set-rating');
      }
    });
  }

  /* ---------- 2b. Výpis produktů ---------- */
  function renderListing() {
    var cards = document.querySelectorAll('.p[data-micro-product-id]');
    for (var i = 0; i < cards.length; i++) {
      (function (card) {
        var id = card.getAttribute('data-micro-product-id');
        if (!SETS[id] || card.getAttribute('data-ys-rating') === '1') return;
        card.setAttribute('data-ys-rating', '1');
        var own = readWrapper(card.querySelector('.stars-wrapper'));

        Promise.all(SETS[id].map(fetchRating)).then(function (items) {
          if (INCLUDE_OWN) items.push(own);
          var r = combine(items);
          if (!r) return;
          var sw = card.querySelector('.stars-wrapper');
          if (!sw) {
            // Šablona dává hvězdičky na začátek .p-in, uděláme totéž.
            var pin = card.querySelector('.p-in');
            if (!pin) return;
            sw = document.createElement('div');
            sw.className = 'stars-wrapper';
            sw.innerHTML = '<span class="stars star-list"></span>';
            pin.insertBefore(sw, pin.firstChild);
          }
          var stars = sw.querySelector('.stars') || sw;
          stars.innerHTML = starsHtml(r.v, true);
          sw.classList.add('ys-set-rating');
          sw.title = fmt(r.v) + ' z 5 · ' + plural(r.c);
        });
      })(cards[i]);
    }
  }

  function run() {
    var b = document.body;
    if (!b) return;
    if (b.classList.contains('type-detail')) { hideEmpty(); renderDetail(); }
    renderListing();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run);
  else run();
  // Šablona po načtení přesouvá hvězdičky; „Načíst další“ přidává karty.
  window.addEventListener('load', function () { setTimeout(renderListing, 300); });
  document.addEventListener('ShoptetDOMPageContentLoaded', function () { setTimeout(renderListing, 300); });
})();
