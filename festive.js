/**
 * Yılbaşı çizimleri: yılbaşı ağacı, mavi Noel Baba ve LinkedIn'li iş ağacı.
 * Yalnızca 1 Aralık - 10 Ocak arasında görünür; sayılara ve düğmelere dokunmaz.
 */
(function (root) {
  'use strict';

  function active(now) {
    var d = now instanceof Date ? now : new Date();
    var m = d.getMonth();
    return m === 11 || (m === 0 && d.getDate() <= 10);
  }

  var STYLE =
    '<style>.fx-t{animation:fx-t 2.4s ease-in-out infinite alternate}.fx-t2{animation-delay:-1.2s}' +
    '.fx-w{animation:fx-w 1.6s ease-in-out infinite alternate;transform-box:fill-box;transform-origin:0% 100%}' +
    '@keyframes fx-t{from{opacity:.55}}@keyframes fx-w{from{transform:rotate(-7deg)}to{transform:rotate(9deg)}}' +
    '@media (prefers-reduced-motion:reduce){.fx-t,.fx-w{animation:none}}</style>';

  function star(x, y, r) {
    var p = [];
    for (var i = 0; i < 10; i++) {
      var a = -Math.PI / 2 + (i * Math.PI) / 5;
      var q = i % 2 ? r * 0.45 : r;
      p.push((x + q * Math.cos(a)).toFixed(1) + ',' + (y + q * Math.sin(a)).toFixed(1));
    }
    return '<polygon points="' + p.join(' ') + '" fill="#f7c44a"/>';
  }

  /** Tree body only: 124 wide, top at 0, trunk ends at 172. */
  var TREE =
    '<rect x="-9" y="148" width="18" height="24" rx="2" fill="#8a5a34"/>' +
    '<path d="M0 62 62 152Q31 165 0 157Q-31 165-62 152Z" fill="#1b6b43"/>' +
    '<path d="M0 32 50 108Q25 120 0 113Q-25 120-50 108Z" fill="#23824f"/>' +
    '<path d="M0 2 36 64Q18 75 0 69Q-18 75-36 64Z" fill="#2f9c63"/>';

  function ball(x, y, c, late) {
    return '<circle class="fx-t' + (late ? ' fx-t2' : '') + '" cx="' + x + '" cy="' + y + '" r="5" fill="' + c + '"/>';
  }

  function inBadge(x, y, s) {
    return (
      '<g transform="translate(' + x + ' ' + y + ') scale(' + s / 20 + ')"><rect width="20" height="20" rx="4" fill="#fff"/>' +
      '<rect x="1.5" y="1.5" width="17" height="17" rx="3" fill="#0a66c2"/>' +
      '<path d="M5.8 8.6v6M5.8 5.6v.1M9.6 14.6V8.6M9.6 11.4q0-2.8 2.4-2.8t2.4 2.8v3.2" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></g>'
    );
  }

  /** Blue Santa, feet at 0,0, about 160 tall, waving and holding a CV. */
  var SANTA =
    '<rect x="-27" y="-13" width="24" height="13" rx="5" fill="#14202b"/><rect x="3" y="-13" width="24" height="13" rx="5" fill="#14202b"/>' +
    '<rect x="-23" y="-32" width="18" height="21" fill="#2f7fd0"/><rect x="5" y="-32" width="18" height="21" fill="#2f7fd0"/>' +
    '<path d="M-31-74-50-50" stroke="#3b93ee" stroke-width="18" stroke-linecap="round"/>' +
    '<g transform="rotate(-9 -58 -46)"><rect x="-76" y="-68" width="32" height="42" rx="3" fill="#fff"/>' +
    '<text x="-60" y="-52" text-anchor="middle" font-family="system-ui,sans-serif" font-size="12" font-weight="700" fill="#0a66c2">CV</text>' +
    '<path d="M-70-45h20M-70-39h20M-70-33h12" stroke="#9db4c9" stroke-width="2"/></g>' +
    '<circle cx="-50" cy="-44" r="8" fill="#fff"/>' +
    '<path d="M-41-24Q-48-84 0-88Q48-84 41-24Q0-14-41-24Z" fill="#3b93ee"/>' +
    '<g class="fx-w"><path d="M31-74 53-98" stroke="#3b93ee" stroke-width="18" stroke-linecap="round"/>' +
    '<path d="M50-107 62-96" stroke="#fff" stroke-width="8" stroke-linecap="round"/><circle cx="62" cy="-109" r="9" fill="#fff"/></g>' +
    '<rect x="-6" y="-70" width="12" height="42" fill="#fff"/><rect x="-44" y="-33" width="88" height="13" rx="6.5" fill="#fff"/>' +
    '<rect x="-44" y="-55" width="88" height="11" fill="#14202b"/><rect x="-10" y="-58" width="20" height="17" rx="3" fill="none" stroke="#f7c44a" stroke-width="4"/>' +
    '<circle cx="0" cy="-106" r="25" fill="#f7cda6"/>' +
    '<path d="M-26-106Q-30-70 0-62Q30-70 26-106Q12-93 0-95Q-12-93-26-106Z" fill="#fff"/>' +
    '<path d="M-5-83Q0-79 5-83" fill="none" stroke="#c96f5b" stroke-width="2.4" stroke-linecap="round"/>' +
    '<ellipse cx="-9" cy="-92" rx="10" ry="5" fill="#eef4fa"/><ellipse cx="9" cy="-92" rx="10" ry="5" fill="#eef4fa"/>' +
    '<circle cx="0" cy="-98" r="4.6" fill="#e9967a"/><circle cx="-9" cy="-106" r="2.5" fill="#14202b"/><circle cx="9" cy="-106" r="2.5" fill="#14202b"/>' +
    '<path d="M-26-116Q-22-156 12-154Q36-152 44-126Q30-138 22-134L26-116Z" fill="#3b93ee"/>' +
    '<rect x="-30" y="-123" width="60" height="13" rx="6.5" fill="#fff"/><circle cx="45" cy="-124" r="8" fill="#fff"/>' +
    inBadge(14, -78, 17);

  /** Christmas tree and blue Santa on snow. Needs a dark blue background behind it. */
  function scene() {
    var snow = [[18, 40], [52, 14], [150, 26], [176, 58], [282, 30], [262, 74], [128, 70], [24, 104], [288, 120], [232, 12]]
      .map(function (p, i) { return '<circle cx="' + p[0] + '" cy="' + p[1] + '" r="' + (i % 3 ? 2 : 3) + '" fill="#fff" opacity=".7"/>'; })
      .join('');
    return (
      '<svg viewBox="0 0 300 212" role="img" aria-label="Yılbaşı ağacının yanında, elinde CV tutan mavi kıyafetli Noel Baba">' + STYLE + snow +
      '<path d="M0 212V190Q70 170 150 184T300 180V212Z" fill="#fff"/>' +
      '<g transform="translate(88 22)">' + TREE +
      '<path d="M-24 54Q2 66 27 48M-37 98Q4 114 41 92M-49 142Q6 158 53 136" fill="none" stroke="#f7c44a" stroke-width="3" stroke-linecap="round"/>' +
      ball(-12, 46, '#e5484d') + ball(14, 60, '#71b7fb', 1) + ball(-26, 88, '#71b7fb', 1) + ball(8, 90, '#e5484d') + ball(30, 104, '#f7c44a') +
      ball(-38, 132, '#e5484d') + ball(-10, 136, '#f7c44a', 1) + ball(20, 130, '#71b7fb') + ball(44, 146, '#e5484d', 1) + star(0, 0, 14) + '</g>' +
      '<g transform="translate(120 182)"><rect x="0" y="0" width="30" height="20" rx="2" fill="#e5484d"/><path d="M15 0v20M15 0q-9-9-9-2t9 2q9-9 9-2t-9 2" fill="none" stroke="#fff" stroke-width="3"/></g>' +
      '<g transform="translate(218 198)">' + SANTA + '</g></svg>'
    );
  }

  function tag(x, y, w, text, fill, ink) {
    return (
      '<path d="M' + x + ' ' + (y - 24) + 'V' + (y - 12) + '" stroke="#f7c44a" stroke-width="2"/>' +
      '<rect x="' + (x - w / 2) + '" y="' + (y - 13) + '" width="' + w + '" height="26" rx="13" fill="' + fill + '"/>' +
      '<text x="' + x + '" y="' + (y + 4.5) + '" text-anchor="middle" font-family="Inter Tight,system-ui,sans-serif" font-size="13" font-weight="600" fill="' + ink + '">' + text + '</text>'
    );
  }

  /** The job tree: a LinkedIn badge on top, recruiter replies as ornaments. */
  function jobTree() {
    return (
      '<svg viewBox="0 0 300 366" role="img" aria-label="Tepesinde LinkedIn rozeti olan, dallarında Görüldü, CV indirildi, Size döneceğiz ve Süreç devam ediyor süsleri asılı iş ağacı">' + STYLE +
      '<ellipse cx="150" cy="350" rx="140" ry="14" fill="#e1ecf6"/>' +
      '<g transform="translate(150 24) scale(1.9)">' + TREE + '</g>' + inBadge(133, 2, 34) +
      ball(128, 88, '#f7c44a') + ball(176, 118, '#e5484d', 1) + ball(92, 214, '#e5484d') + ball(214, 176, '#f7c44a', 1) + ball(66, 296, '#f7c44a', 1) + ball(236, 262, '#e5484d') +
      tag(150, 132, 72, 'Görüldü', '#e8f3ff', '#004182') +
      tag(136, 188, 94, 'CV indirildi', '#e7f6ec', '#17663a') +
      tag(166, 240, 116, 'Size döneceğiz', '#fff4e0', '#7a4b00') +
      tag(146, 292, 150, 'Süreç devam ediyor', '#fdecec', '#9f2b2b') +
      '<g transform="translate(34 318)"><rect width="46" height="30" rx="3" fill="#0a66c2"/><path d="M15 0v-5q0-3 3-3h10q3 0 3 3v5" fill="none" stroke="#0a66c2" stroke-width="4"/><path d="M0 14h46" stroke="#71b7fb" stroke-width="2"/><rect x="19" y="10" width="8" height="8" rx="1.5" fill="#f7c44a"/></g>' +
      '<g transform="translate(210 314)"><rect width="42" height="34" rx="3" fill="#e5484d"/><path d="M21 0v34M0 13h42" stroke="#fff" stroke-width="4"/><path d="M21 0q-13-13-13-3t13 3q13-13 13-3t-13 3" fill="none" stroke="#e5484d" stroke-width="4"/></g></svg>'
    );
  }

  root.BasvuruFestive = {
    active: active,
    scene: scene,
    jobTree: jobTree,
    JOKES: [
      'Noel Baba bile yılda bir kez dönüyor. Bazı İK’lar onu da geçemedi…',
      'Şirketlerin yeni yıl hedefi: “Adaylara dönüş yapmak.” Geçen yıl da aynıydı…',
      'Çoraba hediye yerine “olumlu değerlendirildi” maili bırakıyoruz…',
      'Bütçe onayı bekleyen pozisyonlar yeni yıla da onaysız giriyor…',
    ],
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.BasvuruFestive;
})(globalThis);
