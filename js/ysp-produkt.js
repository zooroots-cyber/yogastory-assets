/* =========================================================
   YOGA STORY – tlačítko „Do košíku“ v popiscích (.ysp)  v1
   Vložit jednou pro celý e-shop (Shoptet: Vzhled a obsah → Editor → HTML kód → Zápatí,
   nebo do samostatného JS souboru jako yoga-story-dvojbalik).
   Popisek pak neobsahuje žádný skript, jen odkaz:
     <a class="ysp-btn" href="#product-detail-form" data-ys-atc>Do košíku</a>
   Volitelně data-price-id="531" = přidá konkrétní položku (např. jiný produkt).
   Bez data-price-id vezme priceId produktu, na jehož stránce jste.
   Když JavaScript neproběhne nebo produkt má nevybranou variantu,
   odkaz jen sjede k nákupnímu formuláři produktu.
   ========================================================= */
(function () {
  function findPriceId(btn) {
    var own = btn.getAttribute('data-price-id');
    if (own) return parseInt(own, 10);
    var form = document.getElementById('product-detail-form');
    if (!form) return null;
    var field = form.querySelector('[name="priceId"]');
    return field && field.value ? parseInt(field.value, 10) : null;
  }

  document.addEventListener('click', function (e) {
    var btn = e.target.closest ? e.target.closest('[data-ys-atc]') : null;
    if (!btn) return;
    var pid = findPriceId(btn);
    if (!pid || isNaN(pid)) return; // necháme odkaz sjet k formuláři
    if (typeof shoptet === 'undefined' || !shoptet.cartShared || typeof shoptet.cartShared.addToCart !== 'function') return;
    e.preventDefault();
    shoptet.cartShared.addToCart({ priceId: pid });
    btn.classList.add('is-added');
    setTimeout(function () { btn.classList.remove('is-added'); }, 1500);
  });
})();
