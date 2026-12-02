/* ===================================================================
   Yoga Story – vánoční lišta s doručením v2.1 (2. 12. 2026)
   v2.1: na mobilu jezdí s přichycenou hlavičkou (vložená do #header); nový text.
   Zjednodušená verze v1 (ys-doruceni-lista.js). Nahrazuje ji, nepoužívat obě.

   Co dělá:
   - Úzká lišta nad hlavičkou: pulzující zelený puntík, dodávka a vánoční termín.
   - Žádné „odešleme dnes / zítra“, aby lišta nekonkurovala Přednostnímu odeslání.
   - V CFG.hideAt (21. 12. v 11:30 českého času) se sama schová, i na stránce,
     kterou má někdo zrovna otevřenou (kontrola každou minutu).
     Čas se bere z prohlížeče návštěvníka, cache souboru to neovlivní.
   - Při scrollu zůstává vidět: na počítači se drží nahoře nad hlavičkou,
     na mobilu je pod vyhledáváním uvnitř přichycené hlavičky Shoptetu.
   - V pokladně (doprava, údaje) se nezobrazuje.

   Měření: PostHog + dataLayer (zobrazení, jednou za stránku).
   =================================================================== */
(function () {
  'use strict';

  if (window.YogaStoryDoruceniV21) return;
  window.YogaStoryDoruceniV21 = true;

  /* ================= NASTAVENÍ ================= */
  var CFG = {
    enabled: true,
    hideAt: '2026-12-21T11:30',     // český čas, od této chvíle se lišta nezobrazí
    sticky: true,                   // na počítači držet lištu při scrollu nahoře
    text: 'Doručení do Vánoc · objednejte nejpozději 21. 12. ve 12:00',
    label: 'Informace o doručení do Vánoc'
  };
  /* ============================================= */

  /* ---------- Český čas ve tvaru RRRR-MM-DDTHH:MM ---------- */
  function pragueNow() {
    var p = {};
    try {
      new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Europe/Prague', year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', hour12: false
      }).formatToParts(new Date()).forEach(function (x) { p[x.type] = x.value; });
      return p.year + '-' + p.month + '-' + p.day + 'T' + ('0' + (+p.hour % 24)).slice(-2) + ':' + p.minute;
    } catch (e) {
      var d = new Date(), z = function (n) { return ('0' + n).slice(-2); };
      return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()) + 'T' + z(d.getHours()) + ':' + z(d.getMinutes());
    }
  }
  function expired() { return pragueNow() >= CFG.hideAt; }

  /* ---------- Pomocníci ---------- */
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function isCheckout() { return /^\/(objednavka|order|action|checkout)(\/|$)/i.test(location.pathname); }
  function track(name, props) {
    try { if (window.posthog && typeof window.posthog.capture === 'function') window.posthog.capture(name, props); } catch (e) {}
    try { (window.dataLayer = window.dataLayer || []).push(Object.assign({ event: name }, props)); } catch (e) {}
  }

  var VAN = '<svg class="ys-dl__van" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 6.5h11v9h-11z"/><path d="M13.5 9.5h4l3 3v3h-7"/><circle cx="6.5" cy="17" r="1.8"/><circle cx="17" cy="17" r="1.8"/></svg>';

  /* ---------- Lišta ----------
     Počítač: nad hlavičkou, při scrollu se drží nahoře (position: sticky).
     Mobil: Merkur si přichytává vlastní hlavičku (.top-navigation-bar a #header),
     lišta se proto vkládá na konec #header a jezdí s ní. Šablona dopočítá
     výšku hlavičky sama (i pro otevřené menu), nic jí nepřepisujeme. */
  var MOBILE = window.matchMedia ? window.matchMedia('(max-width: 767px)') : null;

  function place(bar) {
    var header = document.getElementById('header');
    var wrap = document.querySelector('.overall-wrapper');
    if (MOBILE && MOBILE.matches && header) {
      if (bar.parentNode !== header) header.appendChild(bar);
      bar.classList.remove('is-sticky');
    } else {
      var host = wrap || document.body;
      if (bar.parentNode !== host || host.firstChild !== bar) host.insertBefore(bar, host.firstChild);
      bar.classList.toggle('is-sticky', !!CFG.sticky);
    }
  }

  function build() {
    if (isCheckout() || expired() || document.querySelector('.ys-dl')) return;
    var bar = el('aside', 'ys-dl');
    bar.setAttribute('aria-label', CFG.label);
    var inner = el('div', 'ys-dl__in');
    inner.appendChild(el('span', 'ys-dl__dot'));
    inner.insertAdjacentHTML('beforeend', VAN);
    inner.appendChild(el('span', 'ys-dl__msg', CFG.text));
    bar.appendChild(inner);

    place(bar);
    if (MOBILE) {
      var onChange = function () { place(bar); };
      if (MOBILE.addEventListener) MOBILE.addEventListener('change', onChange);
      else if (MOBILE.addListener) MOBILE.addListener(onChange);
    }
    track('ys_xmas_bar_shown', { mobile: !!(MOBILE && MOBILE.matches) });

    var timer = setInterval(function () {
      if (!expired()) return;
      clearInterval(timer);
      bar.remove();
    }, 60000);
  }

  /* ---------- Styly ---------- */
  function css() {
    if (document.getElementById('ys-dl-css-21')) return;
    var s = el('style'); s.id = 'ys-dl-css-21';
    s.textContent = [
      '.ys-dl,.ys-dl *{box-sizing:border-box}',
      '.ys-dl{position:relative;z-index:50;background:#F7EFE6;color:#101721;border-bottom:1px solid #EADFD2;font-size:14px;line-height:1.35}',
      '.ys-dl.is-sticky{position:sticky;top:0;z-index:60}',
      '.ys-dl__in{max-width:1360px;min-height:38px;margin:0 auto;padding:7px 16px;display:flex;align-items:center;justify-content:center;gap:8px}',
      '.ys-dl__msg{font-weight:600}',
      '.ys-dl__van{flex:0 0 auto;color:#33695F}',
      '.ys-dl__dot{position:relative;flex:0 0 auto;width:9px;height:9px;border-radius:50%;background:#2E9B6B}',
      '.ys-dl__dot::after{content:"";position:absolute;inset:0;border-radius:50%;background:#2E9B6B;animation:ys-dl-pulse 1.8s ease-out infinite}',
      '@keyframes ys-dl-pulse{0%{transform:scale(1);opacity:.7}100%{transform:scale(2.8);opacity:0}}',
      '@media(prefers-reduced-motion:reduce){.ys-dl__dot::after{animation:none}}',
      '@media(max-width:767px){#header .ys-dl{z-index:auto;font-size:12.5px;border-top:1px solid #EADFD2}.ys-dl__in{min-height:34px;padding:6px 10px;gap:7px}.ys-dl__msg{text-align:left}}'
    ].join('');
    (document.head || document.documentElement).appendChild(s);
  }

  function init() {
    if (!CFG.enabled || expired()) return;
    css();
    build();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
