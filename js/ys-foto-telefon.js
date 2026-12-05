/* Yoga Story – fotka Jany Králové místo ikonky telefonu v horní liště (jen desktop) */
(function () {
  var FOTO = 'https://cdn.myshoptet.com/usr/www.yogastory.cz/user/merchant/sn__mek_obrazovky_22-7-2025_10327_www.instagram.com.jpeg';

  var css =
    '.top-navigation-contacts .project-phone.ys-foto::before{display:none!important;content:none!important}' +
    '.top-navigation-contacts .project-phone.ys-foto{display:inline-flex;align-items:center;gap:8px;padding-left:0!important}' +
    '.top-navigation-contacts .ys-foto-img{width:32px;height:32px;border-radius:50%;object-fit:cover;object-position:center 20%;flex:0 0 32px;border:2px solid #fff;box-shadow:0 0 0 1px #3f8072}';
  var s = document.createElement('style');
  s.textContent = css;
  document.head.appendChild(s);

  function vlozit() {
    document.querySelectorAll('.top-navigation-contacts .project-phone').forEach(function (a) {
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
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', vlozit);
  } else {
    vlozit();
  }
})();
