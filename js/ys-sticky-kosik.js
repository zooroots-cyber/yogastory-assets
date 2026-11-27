/* Yoga Story – stálá lišta s cenou a tlačítkem "Do košíku" na detailu produktu (mobil) v1.0 */
(function () {
  'use strict';

  function init() {
    if (document.getElementById('ys-bar')) return;

    var form = document.getElementById('product-detail-form');
    if (!form) return; // nejsme na detailu produktu

    var origBtn = form.querySelector('[data-testid="buttonAddToCart"], .add-to-cart-button');
    if (!origBtn || origBtn.disabled) return; // vyprodáno / nelze koupit

    var priceBox = form.querySelector('.p-final-price-wrapper') ||
                   document.querySelector('.p-final-price-wrapper');
    if (!priceBox || !priceBox.querySelector('.price-final-holder')) return;

    var css =
      '#ys-bar{display:none}' +
      '@media (max-width:767px){' +
      '#ys-bar{display:flex;position:fixed;left:0;right:0;bottom:0;z-index:100;box-sizing:border-box;' +
      'align-items:center;gap:12px;background:#fff;border-top:1px solid #e5e5e5;' +
      'box-shadow:0 -4px 14px rgba(0,0,0,.08);padding:10px 12px;' +
      'padding-bottom:calc(10px + env(safe-area-inset-bottom,0px))}' +
      '#ys-bar .ys-price{flex:0 0 auto;line-height:1.15;white-space:nowrap}' +
      '#ys-bar .ys-old{display:block;font-size:13px;color:#888;text-decoration:line-through}' +
      '#ys-bar .ys-now{display:block;font-size:21px;font-weight:700;color:#23232f}' +
      '#ys-bar button{flex:1 1 auto;min-height:50px;margin:0;border:0;border-radius:30px;' +
      'background:#43b02a;color:#fff;font-size:16px;font-weight:700;text-transform:uppercase;cursor:pointer}' +
      /* původní lištu od Poba na mobilu schováme, jen když ta naše existuje */
      'html.ys-bar-on #js-plugin-header{display:none!important}' +
      'html.ys-bar-on body{padding-bottom:calc(72px + env(safe-area-inset-bottom,0px))}' +
      /* otevřené mobilní menu / okno košíku v hlavičce: lištu schovat */
      'body.navigation-window-visible #ys-bar,body.user-action-visible #ys-bar{display:none}' +
      '}';

    var style = document.createElement('style');
    style.id = 'ys-bar-style';
    style.textContent = css;
    document.head.appendChild(style);

    var bar = document.createElement('div');
    bar.id = 'ys-bar';
    bar.innerHTML =
      '<div class="ys-price"><span class="ys-old"></span><span class="ys-now"></span></div>' +
      '<button type="button">Do košíku</button>';
    document.body.appendChild(bar);
    document.documentElement.classList.add('ys-bar-on');

    var oldEl = bar.querySelector('.ys-old');
    var nowEl = bar.querySelector('.ys-now');

    function text(selector) {
      var el = priceBox.querySelector(selector);
      return el ? el.textContent.trim() : '';
    }

    function syncPrice() {
      var now = text('.price-final-holder');
      var old = text('.price-standard');
      nowEl.textContent = now;
      oldEl.textContent = old;
      oldEl.style.display = old ? 'block' : 'none';
    }

    syncPrice();
    new MutationObserver(syncPrice).observe(priceBox, {
      childList: true, subtree: true, characterData: true
    });

    bar.querySelector('button').addEventListener('click', function () {
      try {
        if (window.posthog && window.posthog.capture) {
          window.posthog.capture('ys_sticky_atc_clicked', { path: location.pathname });
        }
      } catch (e) { /* měření nesmí rozbít nákup */ }

      // Kliknutí předáme původnímu tlačítku, takže proběhne stejná logika košíku.
      origBtn.click();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
