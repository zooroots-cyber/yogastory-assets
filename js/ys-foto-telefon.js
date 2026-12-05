/* Yoga Story – fotka Jany Králové místo ikonky telefonu v horní liště (desktop i mobil) */
(function () {
  var FOTO = 'https://cdn.myshoptet.com/usr/www.yogastory.cz/user/merchant/sn__mek_obrazovky_22-7-2025_10327_www.instagram.com.jpeg';

  // Platí pro horní lištu i mobilní hlavičku (Shoptet tam odkaz kopíruje)
  var css =
    'a.project-phone.ys-foto::before{display:none!important;content:none!important}' +
    'a.project-phone.ys-foto{display:inline-flex!important;align-items:center;justify-content:center;gap:8px;padding-left:0!important}' +
    'a.project-phone.ys-foto .ys-foto-img{display:block;width:32px!important;height:32px!important;min-width:32px;min-height:32px;max-width:none;border-radius:50%!important;object-fit:cover;object-position:center 20%;flex:0 0 32px;border:2px solid #fff;box-shadow:0 0 0 1px #3f8072;box-sizing:border-box}' +
    '.top-navigation-contacts .ys-hodiny{display:inline-block;vertical-align:top;line-height:48px;font-size:14px;margin-left:6px;font-weight:400;opacity:.75;white-space:nowrap}';
  var s = document.createElement('style');
  s.textContent = css;
  document.head.appendChild(s);

  function vlozit() {
    document.querySelectorAll('.top-navigation-contacts .project-phone, .responsive-tools .project-phone').forEach(function (a) {
      if (a.classList.contains('ys-foto')) return;
      var img = document.createElement('img');
      img.src = FOTO;
      img.alt = 'Jana Králová';
      img.className = 'ys-foto-img';
      img.width = 32;
      img.height = 32;
      a.classList.add('ys-foto');
      a.insertBefore(img, a.firstChild);
    });

    // Otevírací doba za číslem – jen horní lišta na desktopu
    document.querySelectorAll('.top-navigation-contacts .project-phone').forEach(function (a) {
      if (a.nextElementSibling && a.nextElementSibling.classList.contains('ys-hodiny')) return;
      var h = document.createElement('span');
      h.className = 'ys-hodiny';
      h.textContent = '(Po–Ne: 9–17)';
      a.insertAdjacentElement('afterend', h);
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', vlozit);
  } else {
    vlozit();
  }
})();
