/**
 * "Sonuçlarım": shows results.html inside LinkedIn, under the top menu.
 * The page runs in an extension iframe, so LinkedIn styles cannot leak in and
 * LinkedIn scripts cannot read the data. If the frame does not load, the same
 * page opens in a tab.
 */
(function (root) {
  'use strict';

  if (root.BasvuruResultsView) return;

  var VIEW_ID = 'basvuru-results-view';
  var CHIP_ATTR = 'data-bt-results-chip';
  var PANEL_ID = 'basvuru-scrape-panel';
  var STORAGE_SNAPSHOT = 'basvuruSnapshot';
  var STORAGE_OPEN_RESULTS = 'basvuruOpenResults';
  var LOAD_TIMEOUT_MS = 5000;
  var STAGE_RE =
    /^(?:kaydedil(?:di|enler)|devam ediyor|başvuruldu|mülakat|arşivlendi|saved|in progress|applied|interview(?:ing)?|archived)(?:\s*[·•(]\s*[\d.,]+\)?)?$/i;

  var host = null;
  var frame = null;
  var frameReady = false;
  var loadTimer = null;
  var tickTimer = null;
  var openPath = '';
  var hasSnapshot = false;

  function navBottom() {
    var nodes = document.querySelectorAll('header.global-nav, #global-nav, .global-nav, [role="banner"]');
    var best = 0;
    for (var i = 0; i < nodes.length; i++) {
      var r = nodes[i].getBoundingClientRect();
      if (r.height >= 20 && r.height <= 140 && r.top <= 10 && r.bottom > best) best = r.bottom;
    }
    return Math.round(best) || 52;
  }

  /** Width taken by the docked scan panel; the small minimized box does not count. */
  function panelInset() {
    var p = document.getElementById(PANEL_ID);
    if (!p || p.classList.contains('bsp-min') || window.innerWidth < 900) return 0;
    return Math.round(p.getBoundingClientRect().width);
  }

  function layout() {
    if (!host) return;
    host.style.setProperty('top', navBottom() + 'px', 'important');
    host.style.setProperty('right', panelInset() + 'px', 'important');
  }

  function openInTab() {
    try {
      chrome.runtime.sendMessage({ type: 'basvuru-open-results-tab' }).catch(function () {});
    } catch (_) {}
  }

  function open() {
    if (host && host.isConnected) {
      layout();
      return;
    }
    host = document.createElement('div');
    host.id = VIEW_ID;
    host.setAttribute('lang', 'tr');
    host.setAttribute('role', 'region');
    host.setAttribute('aria-label', 'Sonuçlarım');
    host.style.cssText =
      'all:initial;position:fixed!important;left:0!important;bottom:0!important;z-index:2147482000!important;display:block!important;';
    var shadow = host.attachShadow({ mode: 'open' });
    var style = document.createElement('style');
    style.textContent =
      ':host{background:#f7f9fb}' +
      '.view{display:flex;flex-direction:column;width:100%;height:100%;font:400 14px/1.4 "Inter Tight",Inter,"Segoe UI",sans-serif;color:#1d2226}' +
      '.bar{flex:none;display:flex;align-items:center;gap:12px;box-sizing:border-box;height:52px;padding:0 20px;background:#fff;border-bottom:1px solid #d6e0e8}' +
      'h1{margin:0;font-size:17px;font-weight:600;letter-spacing:-.02em}' +
      'button{font:600 13px/1 inherit;font-family:inherit;padding:9px 14px;border:1px solid #b7c6d4;border-radius:999px;background:#fff;color:#0a66c2;cursor:pointer}' +
      'button:hover{background:#e8f3ff;border-color:#0a66c2}' +
      'button:focus-visible{outline:2px solid #0a66c2;outline-offset:2px}' +
      '.body{position:relative;flex:1 1 auto;min-height:0}' +
      'iframe{position:absolute;inset:0;width:100%;height:100%;border:0;background:#f7f9fb;color-scheme:light}' +
      '.load{position:absolute;inset:0;display:grid;place-items:center;color:#52606d}';
    var view = document.createElement('div');
    view.className = 'view';
    var bar = document.createElement('div');
    bar.className = 'bar';
    var back = document.createElement('button');
    back.type = 'button';
    back.id = 'back';
    back.textContent = '← LinkedIn’e dön';
    back.addEventListener('click', close);
    var title = document.createElement('h1');
    title.textContent = 'Sonuçlarım';
    bar.append(back, title);
    var body = document.createElement('div');
    body.className = 'body';
    var load = document.createElement('div');
    load.className = 'load';
    load.textContent = 'Sonuçlar açılıyor…';
    frame = document.createElement('iframe');
    frame.title = 'Başvuru sonuçları';
    frame.src = chrome.runtime.getURL('results.html') + '?embed=1';
    body.append(load, frame);
    view.append(bar, body);
    shadow.append(style, view);
    frameReady = false;
    openPath = location.pathname;
    layout();
    document.documentElement.appendChild(host);
    window.addEventListener('resize', layout);
    document.addEventListener('keydown', onKey, true);
    tickTimer = setInterval(function () {
      // A click in LinkedIn's own menu leaves this view.
      if (location.pathname !== openPath) close();
      else layout();
    }, 400);
    loadTimer = setTimeout(function () {
      if (frameReady) return;
      close();
      openInTab();
    }, LOAD_TIMEOUT_MS);
    back.focus({ preventScroll: true });
    paintChip();
  }

  function close() {
    if (!host) return;
    clearInterval(tickTimer);
    clearTimeout(loadTimer);
    window.removeEventListener('resize', layout);
    document.removeEventListener('keydown', onKey, true);
    host.remove();
    host = null;
    frame = null;
  }

  function onKey(ev) {
    if (ev.key !== 'Escape') return;
    ev.stopPropagation();
    close();
  }

  window.addEventListener('message', function (ev) {
    if (!frame || ev.source !== frame.contentWindow || !ev.data) return;
    if (ev.origin !== new URL(chrome.runtime.getURL('')).origin) return;
    if (ev.data.type === 'basvuru-results-ready') {
      frameReady = true;
      clearTimeout(loadTimer);
    }
    if (ev.data.type === 'basvuru-results-close') close();
  });

  /* ---------- "Sonuçlarım" next to the tracker's own stage chips ---------- */

  function onTracker() {
    return /(^|\/)(jobs-tracker|jobs\/tracker)(\/|$)/.test(location.pathname);
  }

  function stageChips() {
    var out = [];
    var nodes = document.querySelectorAll('main [role="radio"], main [role="tab"], main button, main a, main label');
    for (var i = 0; i < nodes.length; i++) {
      var t = String(nodes[i].textContent || '').replace(/\s+/g, ' ').trim();
      if (t.length < 40 && STAGE_RE.test(t)) out.push(nodes[i]);
    }
    return out;
  }

  function isDark() {
    var m = getComputedStyle(document.body).backgroundColor.match(/[\d.]+/g) || [];
    if (m.length < 3 || m[3] === '0') return false;
    return 0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2] < 115;
  }

  function paintChip() {
    var old = document.querySelector('[' + CHIP_ATTR + ']');
    if (!hasSnapshot || !onTracker()) {
      if (old) old.remove();
      return;
    }
    if (old && old.isConnected) {
      old.toggleAttribute('data-dark', isDark());
      return;
    }
    var chips = stageChips();
    if (chips.length < 2) return;
    // Smallest box that holds every stage chip: that is LinkedIn's chip row.
    var box = chips[0].parentElement;
    while (box && !box.contains(chips[chips.length - 1])) box = box.parentElement;
    if (!box || box.tagName === 'MAIN' || box.tagName === 'BODY') return;
    var chip = document.createElement('span');
    chip.setAttribute(CHIP_ATTR, '');
    chip.toggleAttribute('data-dark', isDark());
    var shadow = chip.attachShadow({ mode: 'open' });
    var style = document.createElement('style');
    style.textContent =
      ':host{display:inline-flex;flex:none;align-items:center;margin:0 0 0 8px}' +
      'button{display:inline-flex;align-items:center;gap:6px;height:32px;padding:0 14px;border:1px solid #0a66c2;border-radius:16px;background:#e8f3ff;color:#004182;' +
      'font:600 14px/1 -apple-system,system-ui,"Segoe UI",Roboto,sans-serif;white-space:nowrap;cursor:pointer}' +
      'button:hover{background:#d0e8ff}' +
      ':host([data-dark]) button{background:#17293b;border-color:#71b7fb;color:#a9d2ff}' +
      ':host([data-dark]) button:hover{background:#1f3852}' +
      'button:focus-visible{outline:2px solid #71b7fb;outline-offset:2px}';
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = 'Sonuçlarım';
    btn.addEventListener('click', function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      open();
    });
    shadow.append(style, btn);
    box.appendChild(chip);
  }

  function readSnapshot(snap) {
    hasSnapshot = !!(snap && Array.isArray(snap.applications) && snap.applications.length);
    paintChip();
  }

  chrome.storage.local.get([STORAGE_SNAPSHOT, STORAGE_OPEN_RESULTS], function (data) {
    readSnapshot(data && data[STORAGE_SNAPSHOT]);
    if (data && data[STORAGE_OPEN_RESULTS]) {
      chrome.storage.local.remove(STORAGE_OPEN_RESULTS);
      open();
    }
  });
  chrome.storage.onChanged.addListener(function (changes, area) {
    if (area === 'local' && changes[STORAGE_SNAPSHOT]) readSnapshot(changes[STORAGE_SNAPSHOT].newValue);
  });
  chrome.runtime.onMessage.addListener(function (msg, _sender, sendResponse) {
    if (!msg || msg.type !== 'basvuru-open-results-view') return;
    open();
    sendResponse({ ok: true });
  });
  // LinkedIn redraws the chip row; put the chip back when it disappears.
  setInterval(function () {
    if (!document.hidden && (onTracker() || document.querySelector('[' + CHIP_ATTR + ']'))) paintChip();
  }, 1500);

  root.BasvuruResultsView = { open: open, close: close };
})(globalThis);
