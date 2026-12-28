/**
 * Past-application marks placed inside LinkedIn's own job pages:
 *  - a chip under the company line of every matching card in the job list
 *  - a banner under the title of the open job
 * float-badge.js decides what matches and when; this file only finds the spot and draws.
 * Every mark is a Shadow DOM host. LinkedIn may drop it on a redraw, so callers repaint.
 */
(function (root) {
  'use strict';

  var MARK_ATTR = 'data-bt-mark';
  var BANNER_ATTR = 'data-bt-banner';
  var CARD_ATTR = 'data-bt-applied';
  var OURS_SEL = '[' + MARK_ATTR + '], [' + BANNER_ATTR + ']';
  var CARD_SEL =
    'main li, main [role="listitem"], main div[role="button"], main [data-occludable-job-id], main .job-card-container';

  var CSS = [
    ':host { all: initial; box-sizing: border-box; font-family: -apple-system, system-ui, "Segoe UI", Roboto, sans-serif;',
    '  --fg: #7a4b00; --bg: #fff4e0; --bd: #f0c36d; --ink: #191919; --sub: #5e5e5e; --link: #0a66c2; }',
    ':host([data-tone="job"]) { --fg: #17663a; --bg: #e7f6ec; --bd: #8fcfa8; }',
    ':host([data-dark]) { --fg: #ffd58a; --bg: #33291a; --bd: #8a6a2b; --ink: #f1f3f5; --sub: #b0b7bf; --link: #71b7fb; }',
    ':host([data-dark][data-tone="job"]) { --fg: #9be3b0; --bg: #17301f; --bd: #3d7a55; }',
    ':host([' + MARK_ATTR + ']) { display: block; margin: 4px 0 2px; max-width: 100%; }',
    ':host([' + BANNER_ATTR + ']) { display: block; margin: 12px 0; max-width: 640px; }',
    'button { font: inherit; margin: 0; cursor: pointer; }',
    'button:focus-visible { outline: 2px solid var(--link); outline-offset: 2px; }',
    'svg { flex: none; width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }',
    '.chip { display: inline-flex; align-items: center; gap: 6px; box-sizing: border-box; max-width: 100%; min-height: 24px; padding: 3px 10px 3px 8px;',
    '  border: 1px solid var(--bd); border-radius: 12px; background: var(--bg); color: var(--fg); font-size: 12px; line-height: 16px; font-weight: 600; text-align: left; }',
    '.chip:hover { filter: brightness(.97); }',
    '.chip span { min-width: 0; overflow-wrap: anywhere; }',
    '.banner { display: flex; align-items: flex-start; gap: 12px; box-sizing: border-box; padding: 12px 14px; border: 1px solid var(--bd); border-left-width: 4px; border-radius: 8px; background: var(--bg); color: var(--ink); font-size: 14px; line-height: 20px; }',
    '.banner > svg { width: 20px; height: 20px; color: var(--fg); }',
    '.txt { flex: 1 1 auto; min-width: 0; }',
    '.head { font-weight: 600; }',
    '.past { margin-top: 2px; font-size: 13px; line-height: 18px; color: var(--sub); overflow-wrap: anywhere; }',
    '.all { flex: none; padding: 5px 12px; border: 1px solid var(--link); border-radius: 16px; background: transparent; color: var(--link); font-size: 13px; line-height: 18px; font-weight: 600; white-space: nowrap; }',
    '.all:hover { box-shadow: inset 0 0 0 1px var(--link); }',
  ].join('\n');

  function clean(s) {
    return String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  }

  function isDark(doc) {
    var B = root.BasvuruJobBadges;
    return !!(B && B.pageIsDark && B.pageIsDark(doc));
  }

  /* ---------- dates ---------- */

  /** LinkedIn's "3 hafta önce" was true on the scan day; move it to today. */
  function ageToday(text, scannedAt, now) {
    var S = root.BasvuruStatus;
    var hours = S ? S.ageHours(text) : 1e9;
    var then = Date.parse(scannedAt || '');
    if (hours >= 1e9 || !isFinite(then)) return text;
    var passed = ((now || Date.now()) - then) / 36e5;
    if (passed < 24) return text;
    var days = Math.floor((hours + passed) / 24);
    var n = days < 7 ? days + ' gün' : days < 30 ? Math.floor(days / 7) + ' hafta' : days < 365 ? Math.floor(days / 30) + ' ay' : Math.floor(days / 365) + ' yıl';
    return n + ' önce başvurdu';
  }

  /* ---------- wording ---------- */

  function whenOf(item) {
    return (item && (item.relativeLabel || item.when || item.dateLabel)) || '';
  }

  var STATUS_TEXT = { cv: 'CV’n indirildi', viewed: 'Görüntülendi', unseen: 'Görüntülenmedi', repostUnseen: 'Görüntülenmeden yeniden yayınlandı' };

  /** One wording for the chip, the banner and the floating card. */
  function describe(warning) {
    var items = warning.items || [];
    var first = items[0];
    var when = whenOf(first);
    var out = { tone: warning.thisJob ? 'job' : 'company', chip: '', head: '', past: [] };
    if (warning.thisJob) {
      var st = STATUS_TEXT[first && first.statusId] || '';
      out.chip = ['Başvurdun', when, st].filter(Boolean).join(' · ');
      out.head = when ? 'Bu ilana ' + when + ' başvurdun' : 'Bu ilana başvurdun';
      if (st) out.past.push('Başvurunun durumu: ' + st);
      if (warning.otherCount > 0) {
        out.chip += ' · +' + warning.otherCount + ' başvuru';
        out.past.push(warning.companyName + ' firmasına ' + warning.otherCount + ' başvurun daha var');
      }
      return out;
    }
    var n = warning.modalCount;
    out.chip = 'Bu firmaya ' + n + ' başvuru' + (when ? ' · ' + (n > 1 ? 'son ' : '') + when : '');
    out.head = 'Bu firmaya daha önce ' + n + ' kez başvurdun';
    for (var i = 0; i < items.length && i < 2; i++) {
      out.past.push([items[i].title, whenOf(items[i]), STATUS_TEXT[items[i].statusId]].filter(Boolean).join(' · '));
    }
    return out;
  }

  /* ---------- drawing ---------- */

  function icon(doc, tone) {
    var NS = 'http://www.w3.org/2000/svg';
    var svg = doc.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    var path = doc.createElementNS(NS, 'path');
    path.setAttribute('d', tone === 'job' ? 'M5 12.5l4.5 4.5L19 7.5' : 'M12 7v5l3.5 2M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18z');
    svg.appendChild(path);
    return svg;
  }

  function el(doc, tag, cls, text) {
    var n = doc.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function makeHost(doc, attr, warning, copy, onOpen) {
    var host = doc.createElement('div');
    host.setAttribute(attr, '');
    host.setAttribute('lang', 'tr');
    host.setAttribute('data-tone', copy.tone);
    host.setAttribute('data-sig', warning.signature);
    host.toggleAttribute('data-dark', isDark(doc));
    var shadow = host.attachShadow({ mode: 'open' });
    shadow.appendChild(el(doc, 'style', '', CSS));
    // The card itself is clickable; a click on the mark must not open the job.
    ['pointerdown', 'mousedown', 'mouseup', 'click', 'keydown'].forEach(function (t) {
      host.addEventListener(t, function (ev) {
        ev.stopPropagation();
        if (t === 'click') ev.preventDefault();
      });
    });
    function button(cls, label) {
      var b = el(doc, 'button', cls);
      b.type = 'button';
      b.setAttribute('aria-haspopup', 'dialog');
      b.setAttribute('aria-label', label);
      b.addEventListener('click', function () {
        onOpen(warning, b);
      });
      return b;
    }
    if (attr === MARK_ATTR) {
      var chip = button('chip', warning.companyName + ': ' + copy.chip + '. Geçmiş başvuruları aç');
      chip.append(icon(doc, copy.tone), el(doc, 'span', '', copy.chip));
      shadow.appendChild(chip);
    } else {
      var box = el(doc, 'div', 'banner');
      var txt = el(doc, 'div', 'txt');
      txt.appendChild(el(doc, 'div', 'head', copy.head));
      copy.past.forEach(function (line) {
        txt.appendChild(el(doc, 'div', 'past', line));
      });
      var all = button('all', warning.companyName + ': tüm başvurularını gör');
      all.textContent = 'Tümünü gör';
      box.append(icon(doc, copy.tone), txt, all);
      shadow.appendChild(box);
    }
    return host;
  }

  /**
   * Block-level spot after `node`: climb out of inline boxes and side-by-side rows, so the
   * mark gets its own line instead of squeezing next to the text.
   */
  function insertBelow(node, limit, host) {
    var view = node.ownerDocument.defaultView;
    var cur = node;
    while (cur.parentElement && cur.parentElement !== limit) {
      var ps = view.getComputedStyle(cur.parentElement);
      var stacks = /^(block|flow-root|list-item)$/.test(ps.display) || (ps.display === 'flex' && ps.flexDirection.indexOf('column') === 0);
      var inline = view.getComputedStyle(cur).display.indexOf('inline') === 0 && cur.nextElementSibling;
      if (stacks && !inline) break;
      cur = cur.parentElement;
    }
    cur.parentElement.insertBefore(host, cur.nextSibling);
  }

  /* ---------- job list ---------- */

  /** Smallest element whose text starts with the given line. */
  function leafFor(card, line) {
    var nodes = card.querySelectorAll('span, a, p, div, strong, h3, h4');
    var best = null;
    for (var i = 0; i < nodes.length; i++) {
      if (nodes[i].matches(OURS_SEL) || clean(nodes[i].textContent) !== line) continue;
      if (!nodes[i].getClientRects().length) continue;
      if (!best || best.contains(nodes[i])) best = nodes[i];
    }
    return best;
  }

  /** cache: card -> { text, hit } so an unchanged card costs one textContent read. */
  function matchCard(card, index, ctx, cache) {
    var text = card.textContent;
    var old = cache.get(card);
    if (old && old.text === text) return old.hit;
    var hit = null;
    var C = root.BasvuruBadgesCore;
    var len = clean(text).length;
    if (len >= 10 && len <= 900) {
      var ids = {};
      ctx.jobIdsOfNode(card).forEach(function (id) { ids[id] = 1; });
      var refs = card.querySelectorAll(ctx.jobRefSel);
      for (var r = 0; r < refs.length && r < 12; r++) ctx.jobIdsOfNode(refs[r]).forEach(function (id) { ids[id] = 1; });
      var keys = Object.keys(ids);
      if (keys.length <= 1) {
        var jobId = keys[0] || '';
        var lines = ctx.linesOf(card);
        var group = null;
        var at = -1;
        for (var i = 1; i < lines.length && i < 7 && !group; i++) {
          var name = C.stripLogoSuffix(lines[i].split(/\s*[·•|]\s*/)[0]);
          var g = C.lookupCompany(name, index);
          if (g && (C.isDistinctiveCompanyKey(g.key) || i <= 2)) {
            group = g;
            at = i;
          }
        }
        if (group) {
          var next = lines[at + 1];
          hit = { jobId: jobId, group: group, line: lines[at], place: next && C.isLocationLike(next) ? next : '' };
        } else if (jobId && index.byJobId.has(jobId)) {
          hit = { jobId: jobId, group: index.byKey.get(index.byJobId.get(jobId)), line: lines[1] || lines[0], place: '' };
        }
      }
    }
    cache.set(card, { text: text, hit: hit });
    return hit;
  }

  function dropMark(card) {
    card.removeAttribute(CARD_ATTR);
    var marks = card.querySelectorAll('[' + MARK_ATTR + ']');
    for (var i = 0; i < marks.length; i++) marks[i].remove();
  }

  /**
   * ctx (from float-badge.js): jobIdsOfNode, linesOf, jobRefSel, chromeSel, maxLeft, openModal.
   * maxLeft: on a two-column page only the list column is marked.
   */
  function paintList(doc, index, ctx, cache) {
    var C = root.BasvuruBadgesCore;
    var hits = [];
    var nodes = doc.querySelectorAll(CARD_SEL);
    for (var i = 0; i < nodes.length && i < 600; i++) {
      var card = nodes[i];
      var r = card.getBoundingClientRect();
      if (r.width < 180 || r.height < 48 || r.height > 460 || r.left >= ctx.maxLeft) continue;
      if (card.closest(ctx.chromeSel)) continue;
      var hit = matchCard(card, index, ctx, cache);
      if (hit && hit.group) hits.push({ card: card, hit: hit });
    }
    // li > div.card: both match; the inner one is the card.
    hits = hits.filter(function (a) {
      return !hits.some(function (b) { return b !== a && a.card.contains(b.card); });
    });
    var keep = new Set();
    hits.forEach(function (h) {
      keep.add(h.card);
      var warning = C.buildCompanyWarning(h.hit.group.applications, {
        currentJobId: h.hit.jobId,
        companyName: h.hit.group.company,
        scannedAt: index.scannedAt,
      });
      var copy = describe(warning);
      if (h.card.getAttribute(CARD_ATTR) !== copy.tone) h.card.setAttribute(CARD_ATTR, copy.tone);
      var mark = h.card.querySelector('[' + MARK_ATTR + ']');
      if (mark && mark.getAttribute('data-sig') === warning.signature) {
        mark.toggleAttribute('data-dark', isDark(doc));
        return;
      }
      if (mark) mark.remove();
      var host = makeHost(doc, MARK_ATTR, warning, copy, ctx.openModal);
      var leaf = (h.hit.place && leafFor(h.card, h.hit.place)) || leafFor(h.card, h.hit.line);
      if (leaf) insertBelow(leaf, h.card, host);
      else h.card.appendChild(host);
    });
    var marked = doc.querySelectorAll('[' + CARD_ATTR + ']');
    for (var m = 0; m < marked.length; m++) if (!keep.has(marked[m])) dropMark(marked[m]);
    return hits.length;
  }

  function clearList(doc) {
    var marked = doc.querySelectorAll('[' + CARD_ATTR + ']');
    for (var i = 0; i < marked.length; i++) dropMark(marked[i]);
  }

  /* ---------- open job ---------- */

  function clearBanner(doc) {
    var b = doc.querySelectorAll('[' + BANNER_ATTR + ']');
    for (var i = 0; i < b.length; i++) b[i].remove();
  }

  function shown(node) {
    return !!node && node.isConnected && node.getBoundingClientRect().height > 20;
  }

  /** scope: the open job's top card. Returns true when the banner is really on the page. */
  function paintBanner(doc, scope, jobId, warning, ctx) {
    var have = doc.querySelector('[' + BANNER_ATTR + ']');
    if (shown(have) && have.getAttribute('data-sig') === warning.signature) {
      have.toggleAttribute('data-dark', isDark(doc));
      return true;
    }
    clearBanner(doc);
    if (!scope) return false;
    var title = null;
    var nodes = scope.querySelectorAll('h1, a[href*="/jobs/view/' + jobId + '"], h2');
    for (var i = 0; i < nodes.length && !title; i++) {
      var t = clean(nodes[i].textContent);
      if (t.length > 2 && t.length < 200 && nodes[i].getClientRects().length && !nodes[i].closest(ctx.chromeSel)) title = nodes[i];
    }
    if (!title) return false;
    var host = makeHost(doc, BANNER_ATTR, warning, describe(warning), ctx.openModal);
    insertBelow(title, scope, host);
    if (shown(host) && host.getBoundingClientRect().width > 220) return true;
    host.remove();
    return false;
  }

  root.BasvuruJobMarks = {
    OURS_SEL: OURS_SEL,
    STATUS_TEXT: STATUS_TEXT,
    ageToday: ageToday,
    describe: describe,
    paintList: paintList,
    clearList: clearList,
    paintBanner: paintBanner,
    clearBanner: clearBanner,
    isDark: isDark,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.BasvuruJobMarks;
})(globalThis);
