// Konsola yapıştırılan sürümü üretir: node kur/konsol-olustur.mjs
import fs from 'node:fs';
const root = new URL('../', import.meta.url);
const read = (f) => fs.readFileSync(new URL(f, root), 'utf8');
const files = ['url-allow.js', 'status.js', 'tracker-parse.js', 'tracker-paginate.js', 'tracker-hydrate.js', 'festive.js', 'scrape-panel-ui.js', 'export-html.js'];
const css = read('tokens.css').replace(/@font-face\s*\{[^}]*\}\s*/g, '') + '\n' + read('results.css').replace(/@import\s+url\([^)]+\)\s*;/g, '');
const version = JSON.parse(read('manifest.json')).version;
const out = `/* Başvuru İstatistik ${version}, konsol sürümü. Kaynak: https://github.com/boracomet/linkedin-basvuru-takip
   LinkedIn'deki Başvuruldu sayfanı okur, sonucu bilgisayarına HTML dosyası olarak indirir. Hiçbir yere veri göndermez.
   Bu dosya kur/konsol-olustur.mjs ile üretilir, elle değiştirme. */
(function () {
  if (location.hostname !== 'www.linkedin.com' || !/\\/jobs-tracker/.test(location.pathname)) {
    console.warn('Önce https://www.linkedin.com/jobs-tracker/?stage=applied sayfasını aç, sonra kodu orada yeniden yapıştır.');
    return;
  }
  if (globalThis.BASVURU_KONSOL) { globalThis.BASVURU_KONSOL.ac(); return; }
  var store = {};
  var listeners = [];
  // Uzantı API'lerinin yerine geçer; her şey bu sekmenin belleğinde kalır.
  var chrome = {
    storage: { local: {
      get: function (keys, cb) {
        var o = {};
        [].concat(keys).forEach(function (k) { if (k in store) o[k] = store[k]; });
        if (cb) { setTimeout(cb, 0, o); return; }
        return Promise.resolve(o);
      },
      set: function (o) { Object.assign(store, o); return Promise.resolve(); },
      remove: function (keys) { [].concat(keys).forEach(function (k) { delete store[k]; }); return Promise.resolve(); },
    } },
    runtime: { onMessage: { addListener: function (f) { listeners.push(f); } }, sendMessage: function () { return Promise.resolve(); } },
  };
  var ac = function () { listeners.forEach(function (f) { f({ type: 'basvuru-open-panel' }, null, function () {}); }); };
  globalThis.BASVURU_KONSOL = { ac: ac };
${files.map((f) => `  /* ${f} */\n${read(f)}`).join('\n')}
  globalThis.BasvuruResultsView = {
    open: function () {
      var snap = store.basvuruSnapshot;
      if (!snap) return;
      var E = globalThis.BasvuruExportHtml;
      var html = E.buildStandaloneHtml({ snapshot: snap, css: ${JSON.stringify(css)}, statusJs: ${JSON.stringify(read('status.js'))}, resultsJs: ${JSON.stringify(read('results.js'))} });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
      a.download = E.filenameForDate(new Date());
      a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
    },
    close: function () {},
  };
  /* scrape.js */
${read('scrape.js')}
  ac();
  console.info('Başvuru İstatistik hazır: sağdaki panelden Başlat’a bas. Bitince sonuç dosyası indirilir.');
})();
`;
fs.writeFileSync(new URL('kur/konsol.js', root), out);
console.log('kur/konsol.js', Math.round(out.length / 1024) + ' KB');
