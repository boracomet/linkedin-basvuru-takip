/* Hareketli kurulum anlatımı. Her kare yalnızca zamana bağlı: draw(t). Chrome görüntüleri gerçek ekranlardan alındı. */
{
  const $ = (id) => document.getElementById(id);
  const L = {
    tr: { downloads: 'İndirilenler', newTab: 'Yeni Sekme', ext: 'Uzantılar', search: 'Google’da arayın veya URL’yi yazın', dev: 'Geliştirici modu', load: 'Paketlenmemiş öğe yükle', extract: 'Tümünü ayıkla', dialog: 'Klasör seç', cancel: 'İptal', select: 'Seç', loadX: 119 },
    en: { downloads: 'Downloads', newTab: 'New Tab', ext: 'Extensions', search: 'Search Google or type a URL', dev: 'Developer mode', load: 'Load unpacked', extract: 'Extract All', dialog: 'Select folder', cancel: 'Cancel', select: 'Select', loadX: 88 },
  };
  const STEPS = [
    { at: 0, cap: () => 'ZIP’i aç' },
    { at: 4.5, cap: () => 'chrome://extensions yaz' },
    { at: 8.4, cap: (l) => '“' + l.dev + '” anahtarını aç' },
    { at: 11.8, cap: (l) => '“' + l.load + '” düğmesine bas' },
    { at: 14.6, cap: () => 'Klasörü seç' },
    { at: 21.6, cap: () => 'LinkedIn’de taramayı başlat' },
  ];
  const END = 30;
  const URL_TEXT = 'chrome://extensions';
  const stage = $('stage');
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let lang = (navigator.language || 'tr').toLowerCase().startsWith('tr') ? 'tr' : 'en';
  let time = 0;
  let playing = false;
  let last = 0;

  const folder = '<svg viewBox="0 0 96 76"><path fill="#4b9fe8" d="M4 12a6 6 0 0 1 6-6h24l9 10h43a6 6 0 0 1 6 6v44a6 6 0 0 1-6 6H10a6 6 0 0 1-6-6z"/><path fill="#7cc0f8" d="M4 26h88v40a6 6 0 0 1-6 6H10a6 6 0 0 1-6-6z"/></svg>';
  const zip = '<svg viewBox="0 0 76 92"><path fill="#eef3f8" d="M4 4h48l20 20v64H4z"/><path fill="#c3cfdb" d="M52 4l20 20H52z"/><path fill="#5a6b7d" d="M30 4h8v8h-8zm8 8h8v8h-8zm-8 8h8v8h-8zm8 8h8v8h-8zm-8 8h16v20H30z"/></svg>';
  $('fit').innerHTML = `<div id="world">
    <div id="s-desk"><div class="win"><header><i></i><i></i><i></i><b id="w-dl"></b></header>
      <div class="icon" id="i-zip">${zip}<span>basvuru-istatistik.zip</span></div>
      <div class="icon" id="i-dir">${folder}<span>basvuru-istatistik</span></div></div></div>
    <div id="s-web"><div class="tabs"><i></i><i></i><i></i><b id="w-tab"></b></div>
      <div class="bar"><span id="w-url"></span><img id="w-ext" src="icon32.png" alt=""><em></em></div>
      <div class="view"><img id="v-off" alt=""><img id="v-on" alt=""><img id="v-card" alt=""><img id="v-li" src="img/basvuruldu.webp" alt=""><div id="v-hide"></div><img id="v-panel" src="img/panel.webp" alt=""></div>
      <img id="v-pop" src="img/popup.webp" alt="">
      <div id="v-dlg"><h4 id="w-dlg"></h4><div class="rows"><p id="w-row">${folder}<span>basvuru-istatistik</span></p><p>${folder}<span>CV</span></p></div><footer><span id="w-no"></span><span id="w-ok"></span></footer></div></div>
    <div id="ring"></div>
    <svg id="cur" viewBox="0 0 24 30"><path d="M3 2v21l5.6-5 3.6 8.6 4-1.7-3.6-8.4H20z" fill="#fff" stroke="#111" stroke-width="1.6" stroke-linejoin="round"/></svg></div>`;

  const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);
  const at = (t, k) => {
    if (t <= k[0][0]) return k[0].slice(1);
    for (let i = 1; i < k.length; i++) {
      if (t < k[i][0]) {
        const p = ease((t - k[i - 1][0]) / (k[i][0] - k[i - 1][0]));
        return k[i].slice(1).map((v, n) => k[i - 1][n + 1] + (v - k[i - 1][n + 1]) * p);
      }
    }
    return k[k.length - 1].slice(1);
  };
  const show = (id, on) => { $(id).style.opacity = on ? 1 : 0; };
  const put = (id, text) => { const e = $(id); if (e.textContent !== text) e.textContent = text; };
  const stepAt = (t) => STEPS.reduce((n, s, i) => (t >= s.at ? i : n), 0);

  function draw(t) {
    const l = L[lang];
    const lx = l.loadX;
    const web = t >= 4.5;
    const li = t >= 21.6;
    show('s-desk', !web);
    show('s-web', web);
    show('i-dir', t > 2.3);
    $('i-dir').style.transform = 'scale(' + at(t, [[2.3, 0.4], [2.8, 1]])[0] + ')';
    $('i-zip').classList.toggle('sel', t > 1.6);
    show('v-off', t > 7.3 && t < 9.9);
    show('v-on', t >= 9.9 && t < 18);
    show('v-card', t >= 18 && !li);
    show('v-li', li);
    show('v-hide', li && t < 25.2);
    show('v-panel', t > 27.6);
    show('v-pop', t > 23.7 && t < 25.1);
    show('w-ext', t >= 18);
    show('v-dlg', t > 13.7 && t < 17.9);
    $('w-row').classList.toggle('sel', t > 16);
    $('w-url').classList.toggle('focus', t > 5.7 && t < 7.3);
    $('w-url').classList.toggle('hint', t < 5.9);
    put('w-url', li ? 'linkedin.com/jobs-tracker' : t < 5.9 ? l.search : URL_TEXT.slice(0, Math.ceil((t - 5.9) / 1.1 * URL_TEXT.length)));
    put('w-tab', li ? 'LinkedIn' : t > 7.3 ? l.ext : l.newTab);

    const [x, y] = at(t, [[0, 900, 600], [0.4, 900, 600], [1.4, 430, 320], [4.4, 430, 320], [4.6, 700, 420], [5.5, 330, 64], [8.4, 330, 64], [9.6, 1172, 114], [11.8, 1172, 114], [13.2, lx, 170], [14.6, lx, 170], [15.8, 520, 300], [16.4, 520, 300], [17.4, 803, 541], [18.4, 803, 541], [19.6, 830, 600], [21.6, 830, 600], [23.3, 1104, 64], [23.9, 1104, 64], [24.8, 960, 278], [25.4, 960, 278], [26.9, 1064, 682], [30, 1064, 682]]);
    $('cur').style.transform = `translate(${x}px,${y}px)`;
    const click = [1.6, 1.85, 5.6, 9.8, 13.5, 15.95, 17.7, 23.55, 24.95, 27.2].find((c) => t >= c && t < c + 0.5);
    const r = $('ring').style;
    r.opacity = click === undefined ? 0 : 1 - (t - click) / 0.5;
    r.transform = `translate(${x}px,${y}px) scale(${click === undefined ? 0 : 0.4 + (t - click) * 2.4})`;

    const [cx, cy, z] = at(t, [[0, 540, 330, 1.5], [4.5, 540, 330, 1.5], [4.51, 600, 350, 1], [5.5, 330, 120, 2], [7.4, 330, 120, 2], [8.5, 600, 350, 1.05], [9.5, 1060, 130, 2.4], [11.3, 1060, 130, 2.4], [12.9, 200, 170, 2.3], [13.9, 200, 170, 2.3], [15, 600, 400, 1.65], [17.8, 600, 400, 1.65], [19.2, 522, 390, 1.9], [21.5, 522, 390, 1.9], [21.61, 600, 350, 1], [22.2, 600, 350, 1], [23.3, 1000, 180, 1.9], [25.3, 1000, 180, 1.9], [26.6, 1040, 520, 1.7], [27.7, 1040, 520, 1.7], [28.6, 1040, 300, 1.8], [30, 1040, 300, 1.8]]);
    const pan = (c, size) => Math.min(0, Math.max(size - size * z, size / 2 - c * z));
    $('world').style.transform = `translate(${pan(cx, 1200)}px,${pan(cy, 700)}px) scale(${z})`;

    const n = stepAt(t);
    put('cap', n + 1 + '. ' + (n === 4 && t > 18.2 ? 'Kart çıktıysa kuruldu' : STEPS[n].cap(l)));
    document.querySelectorAll('#steps li').forEach((e, i) => { e.classList.toggle('on', i === n); });
    $('fill').style.width = (t / END) * 100 + '%';
  }

  function setLang(v) {
    lang = v;
    const l = L[v];
    put('w-dl', l.downloads); put('w-dlg', l.dialog); put('w-no', l.cancel); put('w-ok', l.select);
    $('v-off').src = 'img/' + v + '-kapali.webp'; $('v-on').src = 'img/' + v + '-acik.webp'; $('v-card').src = 'img/' + v + '-dolu.webp';
    document.querySelectorAll('[data-l]').forEach((e) => { e.textContent = l[e.dataset.l]; });
    document.querySelectorAll('input[name=dil]').forEach((e) => { e.checked = e.value === v; });
    draw(time);
  }
  function setPlay(on) {
    playing = on;
    last = 0;
    $('play').textContent = on ? 'Durdur' : 'Oynat';
    if (on) requestAnimationFrame(tick);
  }
  function tick(now) {
    if (!playing) return;
    if (last) time = (time + Math.min(0.1, (now - last) / 1000)) % END;
    last = now;
    draw(time);
    requestAnimationFrame(tick);
  }

  new ResizeObserver(() => { $('fit').style.transform = 'scale(' + stage.clientWidth / 1200 + ')'; }).observe(stage);
  document.querySelectorAll('input[name=dil]').forEach((e) => { e.onchange = () => setLang(e.value); });
  // With reduced motion a step shows its last picture instead of playing.
  document.querySelectorAll('#steps button').forEach((b, i) => {
    b.onclick = () => { time = calm ? (STEPS[i + 1] ? STEPS[i + 1].at : END) - 0.3 : STEPS[i].at + 0.02; draw(time); setPlay(!calm); };
  });
  let stopped = calm;
  $('play').onclick = () => { stopped = playing; setPlay(!playing); };
  new IntersectionObserver((e) => { const seen = e[e.length - 1].isIntersecting; if (seen !== playing && !stopped) setPlay(seen); }, { threshold: 0.35 }).observe(stage);
  setLang(lang);
  globalThis.anlatim = { END, seek: (t, v) => { stopped = true; setPlay(false); time = t; if (v && v !== lang) setLang(v); draw(t); } };
}
