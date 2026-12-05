# Yoga Story – vlastní CSS a JS pro e-shop yogastory.cz

Soubory se načítají přímo z GitHub Pages do Shoptetu. Změna v repozitáři se na webu projeví do ~10 minut (cache GitHub Pages), bez nahrávání na FTP.

Adresa: `https://zooroots-cyber.github.io/yogastory-assets/<cesta k souboru>`

| Soubor | Co dělá |
|---|---|
| `css/yoga-story-custom-1.css` | Všechny vlastní styly (rozcestník, bannery, fonty, popisky produktů `.ysp`) |
| `js/ysp-produkt.js` | Tlačítko „Do košíku“ v popiscích `.ysp` |
| `js/yoga-story-dvojbalik-v4.js` | Akce DVOJBALIK (lišta, ceny, kód) |
| `js/ys-sticky-kosik.js` | Plovoucí tlačítko do košíku |
| `js/yogastory-upsell-kosik.js` | Upsell v košíku |
| `js/yoga-story-posthog-shoptet-tracking-v1.5.js` | Měření PostHog (v1.5: i doplněk Upsell od Těžké váhy v košíku) |
| `js/kontrola-emailu-shoptet.js` | Kontrola e-mailu v pokladně |
| `js/ys-hodnoceni.js` | Výhodná balení: hvězdičky a recenze sloučené z produktů v balení |
| `js/ys-doruceni-lista-v2.js` | Vánoční lišta nad hlavičkou (termín doručení do Vánoc), sama se schová 21. 12. v 11:30 |
| `js/ys-foto-telefon.js` | Kulatá fotka Jany Králové místo ikonky telefonu v horní liště a mobilní hlavičce; na desktopu za číslem otevírací doba (Po–Ne: 9–17), na mobilu odznáček se sluchátkem u fotky |

## Pravidla
- Názvy souborů neměnit, Shoptet na ně odkazuje.
- Každá změna = commit s popisem, co a proč. Vrácení = revert commitu.
- Popisky produktů a zdroj CSS pro ně: projekt Yoga Story v Claude (`claude/ysp-produkt.css`, `claude/popisky/`).
