/* ===================================================================
   Yoga Story – hodnocení produktů v1.2 (1. 12. 2026)

   Co dělá:
   1. Produkt bez hodnocení: na detailu skryje šedé hvězdičky
      a text „Neohodnoceno“. Záložka s formulářem „Přidat hodnocení“
      zůstává. (Skrytí dělá CSS v yoga-story-custom-1.css, tady je jen
      záloha pro prohlížeče bez podpory :has.)
   2. Výhodné balení: u názvu na detailu i v kartách výpisu ukáže
      hvězdičky spočítané z hodnocení produktů v balení
      (vážený průměr podle počtu hodnocení, včetně hodnocení balení).
   3. Výhodné balení, recenze (novinka v1.1): blok „Hodnocení produktu“
      hned pod produktem i záložka Recenze ukazují sloučené recenze
      balení a produktů v něm, od nejnovějších. Souhrn a sloupce 5–1
      hvězdiček se sečtou. U každé recenze je napsáno, ke kterému
      produktu patří. Formulář „Přidat hodnocení“ zůstává a ukládá
      hodnocení k balení jako dosud.
   4. Strukturovaná data (pro Google) se nemění. Převzaté recenze
      nemají značky schema.org, takže je Google nepřipíše balení.
   5. Košík (novinka v1.2): pod tlačítkem Pokračovat jeden řádek
      „★★★★★ 5,0 · 254 hodnocení obchodu“. Je až pod tlačítkem, takže
      ho neposune, a tlačítka se nijak nedotýká. Odkaz otevře
      Hodnocení obchodu v novém okně, aby zákazník neodešel z košíku.

   Souhrny hodnocení se ukládají na 6 hodin do prohlížeče.
   Recenze se načítají až po načtení stránky.
   =================================================================== */
(function () {
  'use strict';

  if (window.YogaStoryHodnoceni) return;
  window.YogaStoryHodnoceni = true;

  /* ================= NASTAVENÍ ================= */
  // Klíč = ID balení v Shoptetu. self = štítek pro recenze balení,
  // items = produkty v balení (URL detailu + štítek u recenzí).
  var SETS = {
    476: {
      self: 'Výhodné balení',
      items: [
        { url: '/jogove-karty-naucte-se-jogove-pozice/', name: 'Jógové karty' },
        { url: '/jin-joga-karty-na-uvolneni-a-relax/', name: 'Jin jóga karty' }
      ]
    },
    483: {
      self: 'Výhodné balení',
      items: [
        { url: '/jogove-karty-naucte-se-jogove-pozice/', name: 'Jógové karty' },
        { url: '/jogovy-denik-12-mesicu-jogy/', name: 'Jógový deník' }
      ]
    }
  };
  var INCLUDE_OWN = true;            // započítat i vlastní hodnocení balení
  var CACHE_KEY = 'ys-hodnoceni-v2';
  var CACHE_TTL = 6 * 60 * 60 * 1000;
  var SET_LABEL = 'hodnocení';
  var LIST_HEADING = 'Hodnocení produktů v balení';
  var PAGE = 20;                     // kolik recenzí ukázat najednou
  var MAX_PAGES = 10;                // pojistka: max. 200 recenzí na produkt
  /* ============================================= */

  /* ---------- Pomocníci ---------- */
  function num(s) {
    if (s === null || s === undefined) return null;
    var n = parseFloat(String(s).replace(/[\s ]/g, '').replace(',', '.'));
    return isNaN(n) ? null : n;
  }
  function hasStars(sw) { return !!sw.querySelector('.star-on, .star-half'); }
  function fmt(v) { return v.toFixed(1).replace('.', ','); }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function joinNames(list) {
    if (list.length < 2) return list.join('');
    return list.slice(0, -1).join(', ') + ' a ' + list[list.length - 1];
  }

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

  // Počty hodnocení podle hvězdiček (sloupce 5–1 v sekci Hodnocení).
  function readHist(root) {
    var h = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    var rows = root ? root.querySelectorAll('#ratingTab .rate-list[data-score]') : [];
    for (var i = 0; i < rows.length; i++) {
      var s = rows[i].getAttribute('data-score');
      var cnt = rows[i].querySelector('.rate-count');
      if (h.hasOwnProperty(s) && cnt) h[s] = num(cnt.textContent.replace(/x/i, '')) || 0;
    }
    return h;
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

  // Souhrn hodnocení produktu z jeho detailu: { id, v, c, hist }.
  var pending = {};
  function fetchRating(url) {
    var cache = cacheGet();
    if (cache[url] && cache[url].hist) return Promise.resolve(cache[url]);
    if (pending[url]) return pending[url];
    pending[url] = fetch(url, { credentials: 'same-origin' })
      .then(function (r) { return r.ok ? r.text() : ''; })
      .then(function (html) {
        var doc = new DOMParser().parseFromString(html, 'text/html');
        var r = readWrapper(doc.querySelector('.p-detail-info .stars-wrapper'));
        var idEl = doc.querySelector('#formRating input[name="productId"]');
        r.id = idEl ? idEl.value : null;
        r.hist = readHist(doc);
        var c = cacheGet(); c[url] = r; cacheSet(c);
        return r;
      })
      .catch(function () { return { v: 0, c: 0, id: null, hist: null }; });
    return pending[url];
  }

  function combine(list) {
    var sum = 0, cnt = 0;
    list.forEach(function (r) { if (r && r.c) { sum += r.v * r.c; cnt += r.c; } });
    return cnt ? { v: sum / cnt, c: cnt } : null;
  }

  function starsHtml(v, srText) {
    var on = Math.round(v), h = '';
    for (var i = 1; i <= 5; i++) {
      h += '<span class="star ' + (i <= on ? 'star-on' : 'star-off') + '" aria-hidden="true"></span>';
    }
    if (srText) h += '<span class="sr-only">' + srText + '</span>';
    return h;
  }
  function srAvg(v) { return 'Průměrné hodnocení produktů v balení je ' + fmt(v) + ' z 5 hvězdiček.'; }

  // Vlastní hodnocení balení ze strukturovaných dat Shoptetu (ta neměníme).
  function readOwn() {
    var agg = document.querySelector('.p-detail [itemprop="aggregateRating"]');
    if (agg) {
      var v = agg.querySelector('[itemprop="ratingValue"]');
      var c = agg.querySelector('[itemprop="ratingCount"]');
      v = v && num(v.getAttribute('content')); c = c && num(c.getAttribute('content'));
      if (v !== null && c) return { v: v, c: c };
    }
    // Bez aggregateRating balení vlastní hodnocení nemá.
    return { v: 0, c: 0 };
  }

  function productId() {
    try {
      var dl = window.dataLayer || [];
      for (var i = 0; i < dl.length; i++) {
        if (dl[i] && dl[i].shoptet && dl[i].shoptet.product) return dl[i].shoptet.product.id;
      }
    } catch (e) {}
    return null;
  }

  /* ---------- 1. Detail bez hodnocení (záloha k CSS) ---------- */
  function hideEmpty() {
    var list = document.querySelectorAll('.p-detail-info .stars-wrapper');
    for (var i = 0; i < list.length; i++) {
      var sw = list[i];
      if (!hasStars(sw) && !sw.classList.contains('ys-set-rating')) sw.classList.add('ys-no-rating');
    }
  }

  /* ---------- 2a. Detail balení: hvězdičky u názvu ---------- */
  function renderDetailStars(r) {
    var wrappers = document.querySelectorAll('.p-detail-info .stars-wrapper');
    for (var i = 0; i < wrappers.length; i++) {
      var sw = wrappers[i];
      var stars = sw.querySelector('.stars');
      var label = sw.querySelector('.stars-label');
      if (stars) stars.innerHTML = starsHtml(r.v, srAvg(r.v));
      if (label) label.innerHTML = '<span>' + r.c + ' ' + SET_LABEL + '</span>';
      sw.classList.remove('ys-no-rating');
      sw.classList.add('ys-set-rating');
    }
  }

  /* ---------- 3. Detail balení: sekce Hodnocení ---------- */
  function renderSummary(set, r, hist) {
    var tab = document.getElementById('ratingTab');
    var wrap = document.getElementById('ratingWrapper');
    if (!tab || !wrap) return;

    var h2 = tab.querySelector('h2');
    if (h2) h2.textContent = LIST_HEADING;
    var notice = tab.querySelector('[data-testid="textCommentNotice"]');
    if (notice) notice.remove();
    if (!tab.querySelector('.ys-rating-note')) {
      var note = document.createElement('p');
      note.className = 'ys-rating-note';
      note.textContent = 'Balení obsahuje ' + joinNames(set.items.map(function (x) { return x.name; })) +
        ', proto tu najdete i jejich hodnocení. U každé recenze je uvedeno, ke kterému produktu patří.';
      wrap.parentNode.insertBefore(note, wrap);
    }

    // Tlačítko „Přidat hodnocení“ přeneseme beze změny.
    var add = wrap.querySelector('.add-comment');
    if (add) add.parentNode.removeChild(add);

    var total = 0, s;
    for (s = 1; s <= 5; s++) total += hist[s];
    var rows = '';
    for (s = 5; s >= 1; s--) {
      var w = total ? Math.round(hist[s] / total * 100) : 0;
      rows += '<div class="rate-list" data-score="' + s + '"><div class="rate-star stars"><span class="rate-value"> ' + s + ' </span>' +
        starsHtml(s) + '</div><div class="rate-block"><span class="rate-bar" style="--rate-bar-width: ' + w + '%;">' +
        '<span class="rate-count' + (hist[s] ? ' active' : '') + '">' + hist[s] + 'x</span></span></div></div>';
    }
    var html = '<div class="rate-average-wrap"><div class="rate-average-inner">' +
      '<span class="rate-average" aria-hidden="true"> ' + fmt(r.v) + ' </span>' +
      '<span class="rate-star-wrap"><span class="stars star-list stars--productDetail">' + starsHtml(r.v, srAvg(r.v)) + '</span>' +
      '<span class="stars-label starsLabel--productDetail"><span>' + r.c + ' hodnocení</span></span></span>' +
      '</div></div><div class="votes">' + rows + '</div>';

    var rw = wrap.querySelector('.rate-wrap');
    if (!rw) { rw = document.createElement('div'); wrap.insertBefore(rw, wrap.firstChild); }
    rw.className = 'rate-wrap row ys-set-summary';
    rw.innerHTML = html;
    if (add) rw.querySelector('.votes').appendChild(add);
  }

  // Recenze jednoho produktu přes stejné volání, jaké používá „Zobrazit další“.
  function fetchReviews(id, label) {
    var out = [];
    function page(o) {
      return fetch('/action/productDetail/ajaxRatingLoad?id=' + encodeURIComponent(id) + '&offset=' + o, {
        method: 'POST', credentials: 'same-origin', headers: { 'X-Requested-With': 'XMLHttpRequest' }
      })
        .then(function (r) { return r.ok ? r.text() : ''; })
        .then(function (html) {
          var doc = new DOMParser().parseFromString(html, 'text/html');
          var votes = doc.querySelectorAll('.vote-wrap');
          for (var i = 0; i < votes.length; i++) out.push(prepareVote(votes[i], label));
          if (votes.length >= PAGE && o + 1 < MAX_PAGES) return page(o + 1);
        });
    }
    return page(0).then(function () { return out; }).catch(function () { return out; });
  }

  function prepareVote(v, label) {
    var t = v.querySelector('.vote-time');
    var m = t && t.textContent.match(/(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})/);
    var ts = m ? new Date(+m[3], +m[2] - 1, +m[1]).getTime() : 0;

    // Bez značek schema.org: Google nesmí recenze připsat balení.
    var marked = v.querySelectorAll('[itemprop],[itemscope],[itemtype]');
    for (var i = 0; i < marked.length; i++) {
      marked[i].removeAttribute('itemprop'); marked[i].removeAttribute('itemscope'); marked[i].removeAttribute('itemtype');
    }
    v.removeAttribute('itemprop'); v.removeAttribute('itemscope'); v.removeAttribute('itemtype');

    // Avatary se jinak načítají až skriptem šablony.
    var imgs = v.querySelectorAll('img[data-src]');
    for (var j = 0; j < imgs.length; j++) {
      imgs[j].src = imgs[j].getAttribute('data-src');
      imgs[j].classList.remove('js-postpone-lazyload');
      imgs[j].loading = 'lazy';
    }

    var nameEl = v.querySelector('.vote-name');
    var textEl = v.querySelector('.vote-content');
    var data = {
      name: nameEl ? nameEl.textContent.trim() : '',
      score: v.querySelectorAll('.vote-rating .star-on').length,
      date: t ? t.textContent.trim() : '',
      text: textEl ? textEl.textContent.trim() : '',
      label: label
    };

    var summary = v.querySelector('.vote-summary');
    if (summary) summary.appendChild(tagNode(label));
    return { ts: ts, node: document.importNode(v, true), data: data };
  }

  function tagNode(label) {
    var tag = document.createElement('span');
    tag.className = 'ys-vote-product';
    tag.textContent = 'Produkt: ' + label;
    return tag;
  }

  /* ---------- 3b. Detail balení: blok hodnocení pod produktem ----------
     Blok #product-rating-widget skládá šablona Merkur z hodnocení balení.
     Přepíšeme souhrn a karty sloučenými recenzemi a slider spustíme znovu
     se stejným nastavením, jaké šablona používá u ostatních produktů. */
  var WIDGET_CARDS = 20;
  var SLICK = {
    slidesToShow: 2, slidesToScroll: 1, infinite: true, dots: false, arrows: true,
    speed: 300, adaptiveHeight: false,
    responsive: [{ breakpoint: 1200, settings: { slidesToShow: 2 } }, { breakpoint: 768, settings: { slidesToShow: 1 } }],
    prevArrow: '<button type="button" class="slick-prev prw-arrow prw-arrow-prev" aria-label="Předchozí"></button>',
    nextArrow: '<button type="button" class="slick-next prw-arrow prw-arrow-next" aria-label="Další"></button>'
  };

  function waitFor(sel, ms) {
    return new Promise(function (resolve) {
      var start = Date.now();
      (function tick() {
        var el = document.querySelector(sel);
        if (el || Date.now() - start > ms) return resolve(el);
        setTimeout(tick, 250);
      })();
    });
  }

  function createWidget() {
    var tabs = document.querySelector('.p-detail-tabs-wrapper');
    if (!tabs) return null;
    var w = document.createElement('section');
    w.id = 'product-rating-widget';
    var extra = (document.body.className.match(/\bprw-[\w-]+/g) || [])
      .filter(function (c) { return c !== 'prw-customized'; }).join(' ');
    w.className = 'prw-container prw-placement-before_tabs ' + extra;
    w.setAttribute('role', 'region');
    w.setAttribute('aria-label', 'Hodnocení produktu');
    w.innerHTML = '<div class="homepage-group-title h4">Hodnocení produktu</div>' +
      '<div class="prw-eval-stars"><div class="rate-average-inner"><span class="rate-average" aria-hidden="true"></span>' +
      '<span class="rate-star-wrap"><span class="stars"></span> <span class="stars-label"></span></span></div></div>' +
      '<div class="prw-reviews-slider shop-eval prw-no-slider"></div>' +
      '<div class="prw-button-wrap shop-stat-all"><a class="btn btn-secondary prw-button" href="#ratingTab" data-toggle="tab" data-external="1" data-force-scroll="1">Přečíst další recenze</a></div>';
    tabs.parentNode.insertBefore(w, tabs);
    return w;
  }

  function widgetCard(d) {
    return '<article class="vote-wrap"><div class="vote-header"><span class="vote-summary">' +
      '<span class="vote-name vote-name--nowrap vote-author"><span>' + esc(d.name) + '</span></span>' +
      '<span class="vote-rating"><span class="stars">' + starsHtml(d.score, 'Hodnocení produktu je ' + d.score + ' z 5 hvězdiček.') + '</span>' +
      '<span class="vote-delimeter" aria-hidden="true"></span><span class="vote-time vote-date">' + esc(d.date) + '</span></span>' +
      '<span class="ys-vote-product">Produkt: ' + esc(d.label) + '</span>' +
      '</span></div><div class="vote-content vote-text">' + esc(d.text) + '</div></article>';
  }

  function renderWidget(r, all, ownCount) {
    // Bez vlastních hodnocení šablona blok nevytvoří, jinak na něj chvíli počkáme.
    waitFor('#product-rating-widget', ownCount ? 8000 : 0).then(function (w) {
      w = w || createWidget();
      if (!w) return;
      var title = w.querySelector('.homepage-group-title');
      if (title) title.textContent = LIST_HEADING;
      var avg = w.querySelector('.prw-eval-stars .rate-average');
      var st = w.querySelector('.prw-eval-stars .stars');
      var lb = w.querySelector('.prw-eval-stars .stars-label');
      if (avg) avg.textContent = fmt(r.v);
      if (st) st.innerHTML = starsHtml(r.v, srAvg(r.v));
      if (lb) lb.textContent = r.c + ' hodnocení';

      var slider = w.querySelector('.prw-reviews-slider');
      if (!slider) return;
      var $ = window.jQuery;
      if ($ && slider.classList.contains('slick-initialized')) { try { $(slider).slick('unslick'); } catch (e) {} }
      var withText = all.filter(function (x) { return x.data && x.data.text; }).slice(0, WIDGET_CARDS);
      slider.innerHTML = withText.map(function (x) { return widgetCard(x.data); }).join('');
      if ($ && $.fn && $.fn.slick && withText.length > 2) {
        slider.classList.remove('prw-no-slider');
        try { $(slider).slick(SLICK); } catch (e) { slider.classList.add('prw-no-slider'); }
      }
      w.classList.add('ys-set-widget');
    });
  }

  function renderTabCount(r) {
    var links = document.querySelectorAll('a.shp-tab-link[href="#ratingTab"]');
    for (var i = 0; i < links.length; i++) {
      var txt = links[i].textContent.trim();
      links[i].textContent = /\(\s*\d+\s*\)/.test(txt)
        ? txt.replace(/\(\s*\d+\s*\)/, '(' + r.c + ')')
        : txt + ' (' + r.c + ')';
    }
  }

  function renderList(all) {
    var tab = document.getElementById('ratingTab');
    if (!tab) return;
    all.sort(function (a, b) { return b.ts - a.ts; });

    var list = document.getElementById('ratingsList');
    if (!list) {
      list = document.createElement('div');
      list.id = 'ratingsList';
      list.className = 'ratingsList votes-wrap simple-vote';
      tab.appendChild(list);
    }
    list.innerHTML = '';
    list.classList.add('ys-set-list');

    // Vlastní „Zobrazit další“ Shoptetu by načetl jen recenze balení.
    var oldMore = tab.querySelectorAll('.loadMore:not(.ys-more-wrap)');
    for (var i = 0; i < oldMore.length; i++) oldMore[i].parentNode.removeChild(oldMore[i]);

    var shown = 0;
    var moreWrap = document.createElement('div');
    moreWrap.className = 'loadMore ys-more-wrap';
    var more = document.createElement('button');
    more.type = 'button';
    more.className = 'loadMore__button btn btn-secondary';
    more.textContent = 'Zobrazit další';
    moreWrap.appendChild(more);
    list.parentNode.insertBefore(moreWrap, list.nextSibling);

    function next() {
      var end = Math.min(shown + PAGE, all.length);
      for (; shown < end; shown++) list.appendChild(all[shown].node);
      moreWrap.style.display = shown < all.length ? '' : 'none';
    }
    more.addEventListener('click', next);
    next();
  }

  function renderDetail() {
    var id = productId();
    var set = id && SETS[id];
    if (!set) return;
    var own = readOwn();
    var ownHist = readHist(document);

    Promise.all(set.items.map(function (x) { return fetchRating(x.url); })).then(function (items) {
      var parts = items.slice();
      if (INCLUDE_OWN) parts.push(own);
      var r = combine(parts);
      if (!r) return;
      renderDetailStars(r);

      var hist = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
      parts.forEach(function (p, i) {
        var h = i < items.length ? items[i].hist : ownHist;
        if (!h) return;
        for (var s = 1; s <= 5; s++) hist[s] += h[s] || 0;
      });
      renderSummary(set, r, hist);

      // Recenze: balení + produkty v balení (každý produkt jen jednou).
      var sources = [{ id: id, label: set.self }];
      items.forEach(function (it, i) { if (it.id) sources.push({ id: it.id, label: set.items[i].name }); });
      renderTabCount(r);
      return Promise.all(sources.map(function (s) { return fetchReviews(s.id, s.label); }))
        .then(function (lists) {
          var all = [].concat.apply([], lists);
          renderList(all);
          renderWidget(r, all, own.c);
        });
    });
  }

  /* ---------- 2b. Výpis produktů ---------- */
  function renderListing() {
    var cards = document.querySelectorAll('.p[data-micro-product-id]');
    for (var i = 0; i < cards.length; i++) {
      (function (card) {
        var id = card.getAttribute('data-micro-product-id');
        var set = SETS[id];
        if (!set || card.getAttribute('data-ys-rating') === '1') return;
        card.setAttribute('data-ys-rating', '1');
        var own = readWrapper(card.querySelector('.stars-wrapper'));

        Promise.all(set.items.map(function (x) { return fetchRating(x.url); })).then(function (items) {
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
          stars.innerHTML = starsHtml(r.v, srAvg(r.v));
          sw.classList.add('ys-set-rating');
          sw.title = fmt(r.v) + ' z 5 · ' + r.c + ' ' + SET_LABEL;
        });
      })(cards[i]);
    }
  }

  /* ---------- 5. Košík: hodnocení obchodu pod tlačítkem Pokračovat ---------- */
  var SHOP_URL = '/hodnoceni-obchodu/';

  function fetchShop() {
    var cache = cacheGet();
    if (cache.__shop) return Promise.resolve(cache.__shop);
    return fetch(SHOP_URL, { credentials: 'same-origin' })
      .then(function (r) { return r.ok ? r.text() : ''; })
      .then(function (html) {
        var doc = new DOMParser().parseFromString(html, 'text/html');
        var inner = doc.querySelector('.rate-average-inner');
        var v = inner && num((inner.querySelector('.rate-average') || {}).textContent);
        var m = inner && (inner.querySelector('.stars-label') || {}).textContent;
        m = m && m.match(/(\d[\d\s\u00a0]*)/);
        var r = { v: v || 0, c: m ? num(m[1]) : 0 };
        if (r.c) { var c = cacheGet(); c.__shop = r; cacheSet(c); }
        return r;
      })
      .catch(function () { return null; });
  }

  function cartTrust(r) {
    var ns = document.querySelector('.next-step--cart');
    if (!ns || !r || !r.c || !r.v) return;
    var next = ns.nextElementSibling;
    if (next && next.classList.contains('ys-cart-trust')) return;
    var on = Math.round(r.v), stars = '';
    for (var i = 1; i <= 5; i++) stars += i <= on ? '★' : '<span class="ys-cart-trust__off">★</span>';
    var p = document.createElement('p');
    p.className = 'ys-cart-trust';
    p.innerHTML = '<span class="ys-cart-trust__stars" aria-hidden="true">' + stars + '</span> ' +
      '<strong>' + fmt(r.v) + '</strong><span aria-hidden="true"> · </span>' +
      '<a href="' + SHOP_URL + '" target="_blank" rel="noopener">' + r.c + ' hodnocení obchodu</a>' +
      '<span class="sr-only"> Průměrné hodnocení obchodu je ' + fmt(r.v) + ' z 5.</span>';
    ns.parentNode.insertBefore(p, ns.nextSibling);
  }

  function runCart() {
    if (!/^\/kosik\/?$/.test(location.pathname)) return;
    fetchShop().then(function (r) {
      if (!r) return;
      cartTrust(r);
      // Shoptet při změně košíku souhrn překreslí, řádek pak vrátíme.
      var t;
      new MutationObserver(function () {
        clearTimeout(t);
        t = setTimeout(function () { cartTrust(r); }, 150);
      }).observe(document.body, { childList: true, subtree: true });
    });
  }

  function run() {
    var b = document.body;
    if (!b) return;
    if (b.classList.contains('type-detail')) { hideEmpty(); renderDetail(); }
    renderListing();
    runCart();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run);
  else run();
  // Šablona po načtení přesouvá hvězdičky; „Načíst další“ přidává karty.
  window.addEventListener('load', function () { setTimeout(renderListing, 300); });
  document.addEventListener('ShoptetDOMPageContentLoaded', function () { setTimeout(renderListing, 300); });
})();
