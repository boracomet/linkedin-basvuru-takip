/* Başvuru İstatistik 1.5.0, konsol sürümü. Kaynak: https://github.com/boracomet/linkedin-basvuru-takip
   LinkedIn'deki Başvuruldu sayfanı okur, sonucu bilgisayarına HTML dosyası olarak indirir. Hiçbir yere veri göndermez.
   Bu dosya kur/konsol-olustur.mjs ile üretilir, elle değiştirme. */
(function () {
  if (location.hostname !== 'www.linkedin.com' || !/\/jobs-tracker/.test(location.pathname)) {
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
  /* url-allow.js */
/**
 * URL allowlist shared by the extension.
 *
 * Classic script (content scripts and extension pages such as results.html):
 *   window.BasvuruUrlAllow
 * Node tests: require('./url-allow.js')
 *
 * Job links and company logos are checked before the extension renders or
 * follows them. Replay URLs are the only LinkedIn endpoints api-hook.js may
 * re-send with the user's session.
 */
(function (root) {
  'use strict';

  var JOB_HOST = 'www.linkedin.com';
  var LOGO_HOSTS = {
    'media.licdn.com': true,
    'static.licdn.com': true,
  };

  /** Exact pathnames api-hook.js may replay. Query strings are checked separately. */
  var REPLAY_ALLOW_PATHS = [
    '/voyager/api/graphql',
    '/voyager/api/voyagerJobsDashJobCards',
    '/flagship-web/rsc-action/actions/server-request',
    '/flagship-web/rsc-action/actions/pagination',
  ];

  var REPLAY_PATH = {};
  for (var i = 0; i < REPLAY_ALLOW_PATHS.length; i++) REPLAY_PATH[REPLAY_ALLOW_PATHS[i]] = true;

  var JOBS_QUERY_ID = /^voyagerJobs[A-Za-z0-9]*(\.[A-Za-z0-9_-]+)+$/;
  var TRACKER_MARKER = /opportunity[_-]?tracker/i;
  /** Single path segment after /jobs/view/: optional lowercase slug, then the job id. */
  var JOB_VIEW_SEGMENT = /^(?:[a-z0-9-]+-)?\d{6,}$/;

  function parseHttpsUrl(input) {
    if (typeof input !== 'string') return null;
    var raw = input.trim();
    if (!raw || raw.length > 4096) return null;
    if (/[\u0000-\u001f\u007f\\]/.test(raw)) return null;
    if (/^(?:javascript|data|blob|vbscript):/i.test(raw)) return null;
    if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(raw)) return null;
    var u;
    try {
      u = new URL(raw);
    } catch (_) {
      return null;
    }
    if (u.protocol !== 'https:') return null;
    if (u.username || u.password) return null;
    if (u.port) return null;
    if (!u.hostname || u.hostname.slice(-1) === '.') return null;
    return u;
  }

  function normPath(pathname) {
    var p = String(pathname || '/');
    if (p.length > 1 && p.charAt(p.length - 1) === '/') p = p.slice(0, -1);
    return p;
  }

  function isAllowedJobUrl(url) {
    var u = parseHttpsUrl(url);
    if (!u || u.hostname !== JOB_HOST) return false;
    var path = normPath(u.pathname);
    var view = path.match(/^\/jobs\/view\/([^/]+)$/);
    if (view) return JOB_VIEW_SEGMENT.test(view[1]);
    if (path === '/jobs/search' || path === '/jobs/search-results' || /^\/jobs\/collections\/[^/]+$/.test(path)) {
      return /^\d{6,}$/.test(u.searchParams.get('currentJobId') || '');
    }
    return false;
  }

  /** Parsed https href when the job URL is on the allowlist, otherwise null. */
  function safeJobUrl(url) {
    if (!isAllowedJobUrl(url)) return null;
    var u = parseHttpsUrl(url);
    return u ? u.href : null;
  }

  function isAllowedLogoUrl(url) {
    var u = parseHttpsUrl(url);
    if (!u || !LOGO_HOSTS[u.hostname]) return false;
    var path = u.pathname || '/';
    if (path === '/') return false;
    if (/profile-displayphoto|profile-framedphoto|ghost-person/i.test(path + u.search)) return false;
    return true;
  }

  function jobsQueryIdOk(value) {
    return JOBS_QUERY_ID.test(String(value || ''));
  }

  function queryIdFromBody(body) {
    if (body == null) return '';
    var s = String(body).slice(0, 20000);
    var json = s.match(/"queryId"\s*:\s*"([^"]+)"/);
    if (json) return json[1];
    var form = s.match(/(?:^|[&\n])queryId=([^&\s]+)/);
    if (!form) return '';
    try {
      return decodeURIComponent(form[1]);
    } catch (_) {
      return '';
    }
  }

  function graphqlTargetsJobs(u, body) {
    if (u.searchParams.has('queryId') || /(?:^|[?&])queryId=/i.test(u.search)) {
      return jobsQueryIdOk(u.searchParams.get('queryId'));
    }
    return jobsQueryIdOk(queryIdFromBody(body));
  }

  function firstParam(u, names) {
    for (var i = 0; i < names.length; i++) {
      if (u.searchParams.has(names[i])) return u.searchParams.get(names[i]) || '';
    }
    return null;
  }

  function flagshipTargetsTracker(u, body) {
    var sdui = firstParam(u, ['sduiid', 'sduiId']);
    if (sdui != null) return TRACKER_MARKER.test(sdui);
    if (firstParam(u, ['componentId', 'componentid']) != null) return false;
    var s = body == null ? '' : String(body).slice(0, 20000);
    return TRACKER_MARKER.test(s);
  }

  /**
   * True only for the applied-jobs tracker calls the extension replays.
   * @param {string} url
   * @param {{method?:string, body?:string}|undefined} [opts]
   */
  function isAllowedReplayUrl(url, opts) {
    opts = opts || {};
    var method = String(opts.method || 'GET').toUpperCase();
    if (method !== 'GET' && method !== 'POST') return false;
    var u = parseHttpsUrl(url);
    if (!u || u.hostname !== JOB_HOST) return false;
    var path = normPath(u.pathname);
    if (!REPLAY_PATH[path]) return false;
    if (path === '/voyager/api/graphql') return graphqlTargetsJobs(u, opts.body);
    if (path === '/voyager/api/voyagerJobsDashJobCards') return true;
    return flagshipTargetsTracker(u, opts.body);
  }

  var api = {
    isAllowedJobUrl: isAllowedJobUrl,
    safeJobUrl: safeJobUrl,
    isAllowedLogoUrl: isAllowedLogoUrl,
    isAllowedReplayUrl: isAllowedReplayUrl,
    REPLAY_ALLOW_PATHS: REPLAY_ALLOW_PATHS.slice(),
  };

  root.BasvuruUrlAllow = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this);

  /* status.js */
/**
 * Shared application status — single source of truth for results, scrape, and job badges.
 * Classic script (global BasvuruStatus) + CommonJS for node tests.
 */
(function (root) {
  'use strict';

  var CLOSED_PHRASE = 'Art\u0131k ba\u015fvuru kabul etmiyor';
  var YENIDEN_RE = /yeniden\s+(?:yay\u0131n|payla\u015f)/i;
  var REL_UNIT = 'dakika|saat|g\u00fcn|hafta|ay|y\u0131l';

  var STATUS = {
    CV: 'cv',
    VIEWED: 'viewed',
    REPOST_UNSEEN: 'repostUnseen',
    UNSEEN: 'unseen',
  };

  /*
   * Kısa etiketler. Anahtarlar (cv, viewed, repostUnseen, unseen) sabit.
   * unseen, gönderilip henüz görüntülenmeyen başvuru:
   * "Başvuru gönderildi fakat görüntülenmedi."
   * "Başvurular kapandı" bir durum anahtarı değil: closed bayrağı.
   * Kapalı ilan, gönderilip görüntülenmeyen başvurunun metnini değiştirmez.
   * Rozet metni badges-core CLOSED_STATUS içindedir.
   */
  var LABELS = {
    cv: 'CV indirildi',
    viewed: 'G\u00f6r\u00fcnt\u00fclendi',
    repostUnseen: 'G\u00f6r\u00fcnt\u00fclenmeden yeniden yay\u0131nland\u0131',
    unseen: 'Ba\u015fvuru g\u00f6nderildi fakat g\u00f6r\u00fcnt\u00fclenmedi.',
  };

  var CSS_CLASS = {
    cv: 'cv',
    viewed: 'viewed',
    repostUnseen: 'repost-nv',
    unseen: 'unseen',
  };

  /**
   * LinkedIn writes the same row in several ways ("2 hafta \u00f6nce ba\u015fvurdu", "2 hf. \u00f6nce",
   * "Applied 2w ago"). Every parser reads one form: "<n> <birim> \u00f6nce [ba\u015fvurdu|yay\u0131nlad\u0131|...]".
   */
  var UNIT_TR = [
    [/^(?:minutes?|mins?|m|dakika|dak|dk)$/i, 'dakika'],
    [/^(?:hours?|hrs?|h|saat|sa)$/i, 'saat'],
    [/^(?:days?|d|g\u00fcn|gn|g)$/i, 'g\u00fcn'],
    [/^(?:weeks?|wks?|w|hafta|hft|hf)$/i, 'hafta'],
    [/^(?:months?|mos?|ay)$/i, 'ay'],
    [/^(?:years?|yrs?|y|y\u0131l|yl)$/i, 'y\u0131l'],
  ];
  var EN_AGE_RE =
    /(?:\b(applied|submitted|reposted|posted)\s*:?\s*(?:on\s+linkedin\s+)?)?\b(\d+|an?|one)\s*(minutes?|mins?|m|hours?|hrs?|h|days?|d|weeks?|wks?|w|months?|mos?|years?|yrs?|y)\.?\s+ago\b/gi;
  var EN_WORD_RE = /\b(applied|submitted|reposted|posted)\s+(just now|today|yesterday)\b/gi;
  var TR_ABBR_RE = /(\d+)\s*(dak|dk|sa|gn|g|hft|hf|yl)\.?\s+\u00f6nce/gi;
  var TR_WORD_RE = /(az \u00f6nce|bug\u00fcn|d\u00fcn)\s+(?=ba\u015fvurdu|yeniden|yay\u0131nla|payla\u015f)/gi;

  function unitTr(unit) {
    for (var i = 0; i < UNIT_TR.length; i++) if (UNIT_TR[i][0].test(unit)) return UNIT_TR[i][1];
    return unit;
  }

  function verbTr(verb) {
    var v = String(verb || '').toLowerCase();
    if (v === 'applied' || v === 'submitted') return ' ba\u015fvurdu';
    if (v === 'reposted') return ' yeniden yay\u0131nlad\u0131';
    if (v === 'posted') return ' yay\u0131nlad\u0131';
    return '';
  }

  function canonicalText(text) {
    return String(text == null ? '' : text)
      .replace(EN_AGE_RE, function (_, verb, n, unit) {
        return (/^\d+$/.test(n) ? n : '1') + ' ' + unitTr(unit) + ' \u00f6nce' + verbTr(verb);
      })
      .replace(EN_WORD_RE, function (_, verb, word) {
        var w = word.toLowerCase();
        var age = w === 'yesterday' ? '1 g\u00fcn' : w === 'today' ? '1 saat' : '1 dakika';
        return age + ' \u00f6nce' + verbTr(verb);
      })
      .replace(TR_ABBR_RE, function (_, n, unit) {
        return n + ' ' + unitTr(unit) + ' \u00f6nce';
      })
      .replace(TR_WORD_RE, function (_, word) {
        var w = word.toLowerCase();
        return (w === 'd\u00fcn' ? '1 g\u00fcn' : w === 'bug\u00fcn' ? '1 saat' : '1 dakika') + ' \u00f6nce ';
      });
  }

  function ageHours(text) {
    if (!text) return 1e12;
    var s = canonicalText(text).toLowerCase();
    var m = s.match(new RegExp('(\\d+)\\s*(' + REL_UNIT + ')', 'i'));
    if (!m) return 1e9;
    var n = parseInt(m[1], 10);
    var unit = m[2];
    if (unit.indexOf('dakika') === 0) return n / 60;
    if (unit.indexOf('saat') === 0) return n;
    if (unit.indexOf('g\u00fcn') === 0) return n * 24;
    if (unit.indexOf('hafta') === 0) return n * 24 * 7;
    if (unit.indexOf('ay') === 0) return n * 24 * 30;
    if (unit.indexOf('y\u0131l') === 0) return n * 24 * 365;
    return 1e9;
  }

  function detectCvDownloaded(blob) {
    var s = String(blob || '');
    if (!s) return false;
    // Match per segment so neighbor-row bleed can't turn "CV'yi g\u00f6ster" into a hit
    // via another row's "CV indirildi" in the same mega-blob.
    var parts = s.split(/\n+|\s*[|\u00b7\u2022]\s*/);
    var i;
    for (i = 0; i < parts.length; i++) {
      if (phraseIsCvDownloaded(parts[i])) return true;
    }
    return phraseIsCvDownloaded(s);
  }

  /** True only for employer-download phrases; never "CV'yi g\u00f6ster" / "\u00d6zge\u00e7mi\u015fi g\u00f6ster". */
  function phraseIsCvDownloaded(raw) {
    var s = String(raw || '').replace(/\s+/g, ' ').trim();
    if (!s) return false;
    // Applicant self-service CTAs — never employer download.
    if (
      /(?:cv|\u00f6zge\u00e7mi\u015f|resume).{0,20}(?:g\u00f6ster|goster|ekle|y\u00fckle|yukle|view|show)/i.test(
        s
      ) &&
      !/indirildi|downloaded/i.test(s)
    ) {
      return false;
    }
    if (!/indirildi|downloaded/i.test(s)) return false;
    return (
      /\bcv(?:[\u2019'\u2018`]?(?:niz|n\u0131z|iniz|iniz|yi|y\u0131))?\s+indirildi\b/i.test(s) ||
      /\bcv\s+indirildi\b/i.test(s) ||
      /\u00f6zge\u00e7mi\u015f(?:iniz)?\s+indirildi\b/i.test(s) ||
      /(?:resume|cv)\s+downloaded\b/i.test(s)
    );
  }

  /**
   * Employer viewed the application — never from "g\u00f6r\u00fcnt\u00fclenmeden" /
   * "bak\u0131lmadan", never from LinkedIn job-card "G\u00f6r\u00fcnt\u00fclendi",
   * never from "CV'yi g\u00f6ster".
   */
  function detectApplicationViewed(blob) {
    var s = String(blob || '');
    if (!s) return false;
    if (/g\u00f6r\u00fcnt\u00fclenmeden|bak\u0131lmadan/i.test(s)) return false;
    var parts = s.split(/\n+|\s*[|\u00b7\u2022]\s*/);
    var i;
    for (i = 0; i < parts.length; i++) {
      if (phraseIsApplicationViewed(parts[i])) return true;
    }
    return phraseIsApplicationViewed(s);
  }

  function phraseIsApplicationViewed(raw) {
    var s = String(raw || '').replace(/\s+/g, ' ').trim();
    if (!s) return false;
    if (/g\u00f6r\u00fcnt\u00fclenmeden|bak\u0131lmadan/i.test(s)) return false;
    // Lone "G\u00f6r\u00fcnt\u00fclendi" (job-card applicant view) — not employer.
    if (/^g\u00f6r\u00fcnt\u00fclendi$/i.test(s)) return false;
    return (
      /ba\u015fvuru(?:nuz)?\s+g\u00f6r\u00fcnt\u00fclendi(?!\w)/i.test(s) ||
      /application\s+viewed/i.test(s)
    );
  }

  function detectClosed(blob) {
    var s = String(blob || '');
    return s.indexOf(CLOSED_PHRASE) !== -1 || /no longer (accepting|taking) applications/i.test(s);
  }

  function detectYenidenPhrase(blob) {
    return YENIDEN_RE.test(String(blob || ''));
  }

  function hay(app) {
    return [
      app.rawStatus || '',
      app.publishedAt || '',
      app.postingStatus || '',
      app.rawBlob || '',
      app.trackerText || '',
    ].join(' ');
  }

  /** Prefer publishedAt; else parse relative publish/repost from postingStatus. */
  function resolvePublishedAt(app) {
    if (app.publishedAt) return String(app.publishedAt);
    var ps = String(app.postingStatus || '');
    var m = ps.match(
      new RegExp(
        '(\\d+\\s+(?:' +
          REL_UNIT +
          ')\\s+\\u00f6nce(?:\\s+yeniden)?\\s+(?:yay\\u0131nla(?:d\\u0131|nd\\u0131)|payla\\u015ft\\u0131))',
        'i'
      )
    );
    if (m) return m[1].replace(/\s+/g, ' ').trim();
    if (/yay\u0131nla|payla\u015f/i.test(ps)) return ps;
    return '';
  }

  /**
   * Publish/repost is STRICTLY newer than apply (smaller age in hours).
   * Equal ages (e.g. both "1 hafta \u00f6nce") are NOT after-apply.
   */
  function isRepublishedAfterApply(app) {
    var appliedAt = app.appliedAt || '';
    var publishedAt = resolvePublishedAt(app);
    if (!appliedAt || !publishedAt) return false;
    var pubH = ageHours(publishedAt);
    var appH = ageHours(appliedAt);
    if (!(pubH < 1e9 && appH < 1e9)) return false;
    return pubH < appH;
  }

  function hasCv(app) {
    // Prefer rawStatus when present so corrections recompute without trusting stale booleans.
    if (app.rawStatus != null && String(app.rawStatus).length) {
      return detectCvDownloaded(app.rawStatus);
    }
    if (app.cvDownloaded === true) return true;
    return detectCvDownloaded(hay(app));
  }

  function hasViewed(app) {
    if (app.rawStatus != null && String(app.rawStatus).length) {
      return detectApplicationViewed(app.rawStatus);
    }
    var h = hay(app);
    if (/g\u00f6r\u00fcnt\u00fclenmeden|bak\u0131lmadan/i.test(h)) return false;
    if (app.applicationViewed === true) return true;
    return detectApplicationViewed(h);
  }

  function isClosedApp(app) {
    if (app.closed === true) return true;
    return detectClosed(hay(app)) || detectClosed(app.postingStatus || '');
  }

  /**
   * Exactly ONE primary status, priority: cv > viewed > repostUnseen > unseen.
   * Closed is a separate secondary flag.
   */
  function applicationStatus(app) {
    var a = app || {};
    var closed = isClosedApp(a);
    var id;
    if (hasCv(a)) id = STATUS.CV;
    else if (hasViewed(a)) id = STATUS.VIEWED;
    else if (isRepublishedAfterApply(a)) id = STATUS.REPOST_UNSEEN;
    else id = STATUS.UNSEEN;

    return {
      id: id,
      label: LABELS[id],
      cssClass: CSS_CLASS[id],
      closed: closed,
      seen: id === STATUS.CV || id === STATUS.VIEWED,
      repostUnseen: id === STATUS.REPOST_UNSEEN,
    };
  }

  /**
   * LinkedIn renders a verified posting's title twice, with a hidden
   * "(Do\u011frulanm\u0131\u015f i\u015f ilan\u0131)" note in between. Keep the title once.
   */
  function cleanJobTitle(title) {
    var t = String(title == null ? '' : title).replace(/\s+/g, ' ').trim();
    var m = t.match(/^(.*?)\s*\((?:do\u011frulanm\u0131\u015f(?: i\u015f)? ilan\u0131?|verified(?: job)?(?: post(?:ing)?)?)\)\s*(.*)$/i);
    return m ? m[1] || m[2] : t;
  }

  function enrichApplication(app) {
    var next = Object.assign({}, app);
    if (next.jobTitle) next.jobTitle = cleanJobTitle(next.jobTitle);
    // When rawStatus exists, refresh booleans from it before status pick.
    if (next.rawStatus != null && String(next.rawStatus).length) {
      next.cvDownloaded = detectCvDownloaded(next.rawStatus);
      next.applicationViewed = detectApplicationViewed(next.rawStatus);
    }
    var st = applicationStatus(next);
    next.statusId = st.id;
    next.statusLabel = st.label;
    next.repostedWithoutView = st.id === STATUS.REPOST_UNSEEN;
    next.closed = st.closed;
    if (st.id === STATUS.CV) next.cvDownloaded = true;
    if (st.id === STATUS.VIEWED) next.applicationViewed = true;
    if (st.id === STATUS.UNSEEN || st.id === STATUS.REPOST_UNSEEN) {
      if (next.rawStatus != null && String(next.rawStatus).length) {
        next.cvDownloaded = detectCvDownloaded(next.rawStatus);
        next.applicationViewed = detectApplicationViewed(next.rawStatus);
      }
    }
    return next;
  }

  function summarizeStatuses(apps) {
    var counts = { cv: 0, viewed: 0, repostUnseen: 0, unseen: 0 };
    var closed = 0;
    var list = apps || [];
    for (var i = 0; i < list.length; i++) {
      var st = applicationStatus(list[i]);
      counts[st.id] += 1;
      if (st.closed) closed += 1;
    }
    return {
      counts: counts,
      closed: closed,
      total: list.length,
      seen: counts.cv + counts.viewed,
      notSeen: counts.unseen + counts.repostUnseen,
      anyRepostUnseen: counts.repostUnseen > 0,
      majorityUnseen: list.length > 0 && counts.unseen + counts.repostUnseen > list.length / 2,
    };
  }

  /** Job-search card overlay flags for a company. */
  function companyOverlayFlags(apps) {
    var sum = summarizeStatuses(apps);
    return {
      anyRepostUnseen: sum.anyRepostUnseen,
      majorityUnseen: sum.majorityUnseen,
      summary: sum,
    };
  }

  var api = {
    STATUS: STATUS,
    LABELS: LABELS,
    CSS_CLASS: CSS_CLASS,
    CLOSED_PHRASE: CLOSED_PHRASE,
    YENIDEN_RE: YENIDEN_RE,
    canonicalText: canonicalText,
    ageHours: ageHours,
    detectCvDownloaded: detectCvDownloaded,
    detectApplicationViewed: detectApplicationViewed,
    phraseIsCvDownloaded: phraseIsCvDownloaded,
    phraseIsApplicationViewed: phraseIsApplicationViewed,
    detectClosed: detectClosed,
    detectYenidenPhrase: detectYenidenPhrase,
    resolvePublishedAt: resolvePublishedAt,
    isRepublishedAfterApply: isRepublishedAfterApply,
    applicationStatus: applicationStatus,
    cleanJobTitle: cleanJobTitle,
    enrichApplication: enrichApplication,
    summarizeStatuses: summarizeStatuses,
    companyOverlayFlags: companyOverlayFlags,
    isClosed: isClosedApp,
  };

  root.BasvuruStatus = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this);

  /* tracker-parse.js */
/**
 * Pure tracker-row text parsing + dedupe keys (no DOM).
 * Used by scrape.js and node tests.
 */
(function (root) {
  'use strict';

  var CLOSED_PHRASE = 'Art\u0131k ba\u015fvuru kabul etmiyor';
  var REPOST_PHRASE = 'yeniden yay\u0131nlad\u0131';
  var REL_ONCE = '\\d+\\s+(?:dakika|saat|g\\u00fcn|hafta|ay|y\\u0131l)\\s+\\u00f6nce';
  var YENIDEN_RE = /yeniden\s+(?:yay\u0131n|payla\u015f)/i;
  var UNKNOWN_COMPANY = 'Bilinmeyen \u015firket';
  var uniqKeep = 0;

  var COUNTRY =
    '(?:T\u00fcrkiye|Turkey|Turkiye|Germany|Deutschland|United Kingdom|UK|USA|United States|Netherlands|Nederland|Poland|Polska|Canada|France|Spain|Espa\u00f1a|Italy|Italia|European Union|EMEA|Europe|Avrupa)';
  var COUNTRY_ONLY_RE = new RegExp('^' + COUNTRY + '(?:\\s*\\([^)]*\\))?$', 'i');
  var ENDS_WITH_COUNTRY_RE = new RegExp(',\\s*' + COUNTRY + '(?:\\s*\\([^)]*\\))?$', 'i');
  var LEGAL_SUFFIX_RE =
    /,\s*(?:Inc|Ltd|LLC|L\.L\.C|GmbH|AG|S\.A|A\.\u015e|A\.S|Ltd\.?\s*\u015eti|Corp|Co|PLC|BV|B\.V|SRL|S\.R\.L|Oy|AB|AS|SE)\.?\b/i;

  /**
   * Location / work-type strings that must never be used as company names.
   * A company name that merely contains a country word ("Randstad Türkiye",
   * "Octet Turkey") is still a company.
   */
  function isLocationLike(text) {
    var s = String(text || '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!s || s.length < 2) return false;
    if (COUNTRY_ONLY_RE.test(s)) return true;
    if (/\((?:Uzaktan|Hybrid|Hibrit|\u0130\u015f yerinde|Remote|On-?site)\)/i.test(s)) return true;
    if (/^(?:Uzaktan|Hybrid|Hibrit|\u0130\u015f yerinde|Remote|On-?site)$/i.test(s)) return true;
    if (LEGAL_SUFFIX_RE.test(s)) return false;
    if (ENDS_WITH_COUNTRY_RE.test(s)) return true;
    // "İstanbul, Türkiye" / "Berlin, Germany" / "Şişli (İş yerinde)"
    if (/^[A-Z\u00c7\u011e\u0130\u00d6\u015e\u00dc\u00c2Âa-z\u00e7\u011f\u0131\u00f6\u015f\u00fc\u00e2â\s\-']+,\s*[A-Z\u00c7\u011e\u0130\u00d6\u015e\u00dc]/u.test(s)) {
      return true;
    }
    if (/\([^)]*(?:Uzaktan|Hybrid|Hibrit|\u0130\u015f yerinde|Remote|On-?site)[^)]*\)/i.test(s) && s.length < 80) {
      return true;
    }
    return false;
  }

  /**
   * Resolve company vs location when LinkedIn shows "İstanbul · (Uzaktan)" without a company.
   * @returns {{company:string|null,location:string|null,workType:string|null}}
   */
  function resolveCompanyAndLocation(opts) {
    opts = opts || {};
    var company = opts.company != null ? String(opts.company).replace(/\s+/g, ' ').trim() : '';
    var location = opts.location != null ? String(opts.location).replace(/\s+/g, ' ').trim() : '';
    var workType = opts.workType != null ? String(opts.workType).replace(/\s+/g, ' ').trim() : '';
    var logoCompany = opts.logoCompany != null ? String(opts.logoCompany).replace(/\s+/g, ' ').trim() : '';
    var ariaCompany = opts.ariaCompany != null ? String(opts.ariaCompany).replace(/\s+/g, ' ').trim() : '';

    if (company && isLocationLike(company)) {
      // Mis-parsed: location (and maybe work type) sat in the company slot
      if (!location) location = company;
      else if (!workType && /\((?:Uzaktan|Hybrid|Hibrit|\u0130\u015f yerinde|Remote)/i.test(location)) {
        workType = location;
        location = company;
      } else if (!workType) {
        location = company + (location ? ' \u00b7 ' + location : '');
      }
      company = '';
    }

    if (location && !workType) {
      var wt = location.match(/\(([^)]*(?:Uzaktan|Hybrid|Hibrit|\u0130\u015f yerinde|Remote|On-?site)[^)]*)\)/i);
      if (wt) {
        workType = wt[1].trim();
        location = location.replace(wt[0], '').replace(/\s*[·•]\s*$/, '').trim();
      }
    }

    if (!company) {
      if (logoCompany && !isLocationLike(logoCompany)) company = logoCompany;
      else if (ariaCompany && !isLocationLike(ariaCompany)) company = ariaCompany;
    }

    if (!company) company = UNKNOWN_COMPANY;

    return {
      company: company || null,
      location: location || null,
      workType: workType || null,
    };
  }

  function canonicalText(text) {
    var S = root.BasvuruStatus;
    return S && S.canonicalText ? S.canonicalText(text) : String(text == null ? '' : text);
  }

  /**
   * The age that belongs to the application. A row also carries posting and "viewed" ages,
   * so an explicit "ba\u015fvurdu" wins and posting ages are never used.
   */
  function pickAppliedAge(text) {
    var s = canonicalText(text).replace(/\s+/g, ' ');
    var m =
      s.match(new RegExp('(' + REL_ONCE + '\\s+ba\\u015fvurdu)', 'i')) ||
      s.match(new RegExp('(' + REL_ONCE + ')(?!\\s+(?:yeniden|yay\\u0131n|payla\\u015f|g\\u00f6r\\u00fcnt|indirildi))', 'i'));
    return m ? m[1].trim() : null;
  }

  function detectCv(blob) {
    if (root.BasvuruStatus && root.BasvuruStatus.detectCvDownloaded) {
      return root.BasvuruStatus.detectCvDownloaded(blob);
    }
    return (
      /\bcv\s+indirildi/i.test(String(blob || '')) ||
      /\u00f6zge\u00e7mi\u015f(?:iniz)?\s+indirildi/i.test(String(blob || '')) ||
      /resume\s+downloaded/i.test(String(blob || ''))
    );
  }

  function detectViewed(blob) {
    if (root.BasvuruStatus && root.BasvuruStatus.detectApplicationViewed) {
      return root.BasvuruStatus.detectApplicationViewed(blob);
    }
    var s = String(blob || '');
    if (/g\u00f6r\u00fcnt\u00fclenmeden|bak\u0131lmadan/i.test(s)) return false;
    return (
      /ba\u015fvuru(?:nuz)?\s+g\u00f6r\u00fcnt\u00fclendi(?!\w)/i.test(s) ||
      /application\s+viewed/i.test(s)
    );
  }

  /**
   * Parse applied / publish / closed / viewed / cv from a single row's text blob.
   */
  function parseTrackerRowText(blob) {
    var text = canonicalText(blob).replace(/\s+/g, ' ').trim();
    var appliedAt = pickAppliedAge(text);

    var closed =
      text.indexOf(CLOSED_PHRASE) !== -1 ||
      /no longer (accepting|taking) applications/i.test(text);

    var publishedAt = null;
    var yenidenPhrase = false;
    var repTimed = text.match(
      new RegExp(
        '(' + REL_ONCE + '\\s+yeniden\\s+(?:yay\\u0131nlad\\u0131|payla\\u015ft\\u0131))',
        'i'
      )
    );
    var pubTimed = text.match(
      new RegExp('\\(?\\s*(' + REL_ONCE + '\\s+yay\\u0131nla(?:d\\u0131|nd\\u0131))\\s*\\)?', 'i')
    );
    if (repTimed) {
      publishedAt = repTimed[1].replace(/\s+/g, ' ').trim();
      yenidenPhrase = true;
    } else if (YENIDEN_RE.test(text)) {
      yenidenPhrase = true;
      publishedAt = pubTimed
        ? pubTimed[1].replace(/\s+/g, ' ').trim().replace(/yay\u0131nland\u0131/i, 'yay\u0131nlad\u0131')
        : REPOST_PHRASE;
    } else if (pubTimed) {
      publishedAt = pubTimed[1]
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/yay\u0131nland\u0131/i, 'yay\u0131nlad\u0131');
    }

    var postingStatus = null;
    if (closed) postingStatus = CLOSED_PHRASE;
    else if (publishedAt) postingStatus = publishedAt;

    return {
      appliedAt: appliedAt,
      publishedAt: publishedAt,
      postingStatus: postingStatus,
      yenidenPhrase: yenidenPhrase,
      closed: closed,
      applicationViewed: detectViewed(text),
      cvDownloaded: detectCv(text),
      rawStatus: text || null,
    };
  }

  function rowDedupeKey(row) {
    if (!row) return 'keep:' + ++uniqKeep;
    var applied = row.appliedAt ? String(row.appliedAt).replace(/\s+/g, ' ').trim() : '';
    if (row.jobId) {
      // Same job may appear twice with different applied times — keep both.
      return applied ? 'id:' + String(row.jobId) + '|' + applied : 'id:' + String(row.jobId);
    }
    var url = row.jobUrl ? String(row.jobUrl) : '';
    if (url) {
      var m = url.match(/\/jobs\/view\/(\d+)/);
      if (m) {
        return applied ? 'id:' + m[1] + '|' + applied : 'id:' + m[1];
      }
      return applied ? 'url:' + url + '|' + applied : 'url:' + url;
    }
    // Deleted / no-link rows: stable synthetic key (include page when known)
    var syn =
      'syn:' +
      (row.company || '') +
      '|' +
      (row.jobTitle || '') +
      '|' +
      applied +
      '|' +
      (row._pageIndex != null ? String(row._pageIndex) : '');
    if (syn !== 'syn:|||') return syn;
    return 'keep:' + ++uniqKeep;
  }

  function resetDedupeCounter() {
    uniqKeep = 0;
  }

  var AGE_STOP_CONSECUTIVE = 5;
  var AGE_STOP_FULL_PAGE_MIN_PARSED = 3;

  function ymd(date) {
    if (!date) return '';
    var y = date.getFullYear();
    var m = String(date.getMonth() + 1);
    var day = String(date.getDate());
    if (m.length < 2) m = '0' + m;
    if (day.length < 2) day = '0' + day;
    return y + '-' + m + '-' + day;
  }

  /**
   * Parse "X g\u00fcn/hafta/ay/y\u0131l \u00f6nce ba\u015fvurdu" into a Date.
   */
  function parseRelativeToDate(appliedAt, now) {
    if (!appliedAt) return null;
    now = now || new Date();
    var s = canonicalText(appliedAt).toLowerCase();
    var m = s.match(/(\d+)\s*(dakika|saat|g\u00fcn|hafta|ay|y\u0131l)/i);
    if (!m) return null;
    var n = parseInt(m[1], 10);
    if (!isFinite(n)) return null;
    var unit = m[2];
    var d = new Date(now.getTime());
    if (unit.indexOf('dakika') === 0) d.setMinutes(d.getMinutes() - n);
    else if (unit.indexOf('saat') === 0) d.setHours(d.getHours() - n);
    else if (unit.indexOf('g\u00fcn') === 0) d.setDate(d.getDate() - n);
    else if (unit.indexOf('hafta') === 0) d.setDate(d.getDate() - n * 7);
    else if (unit.indexOf('ay') === 0) d.setMonth(d.getMonth() - n);
    else if (unit.indexOf('y\u0131l') === 0) d.setFullYear(d.getFullYear() - n);
    else return null;
    return d;
  }

  function isWithinCutoff(appliedAt, cutoff, now) {
    if (!cutoff) return true;
    var d = parseRelativeToDate(appliedAt, now);
    if (!d) return true;
    return ymd(d) >= cutoff;
  }

  /**
   * Confident signal that remaining pages are outside the selected applied-at range.
   * Does not stop on a single posted-date-sorted stray.
   * Range "T\u00fcm\u00fc" (cutoff null) never stops.
   *
   * Stop when:
   *  - N consecutive parsed out-of-range rows on the same page (N=5), or
   *  - every parsed appliedAt on the page is outside and at least 3 were parsed.
   * In-range rows on the stopping page are still returned in inRangeRows.
   *
   * @param {Array<{appliedAt?: string}>} pageRows
   * @param {string|null} cutoff YYYY-MM-DD or null
   * @param {Date} [now]
   * @param {{consecutiveN?: number, fullPageMinParsed?: number}} [opts]
   */
  function pageAgeStopDecision(pageRows, cutoff, now, opts) {
    now = now || new Date();
    opts = opts || {};
    var consecutiveN = opts.consecutiveN != null ? opts.consecutiveN : AGE_STOP_CONSECUTIVE;
    var fullPageMin =
      opts.fullPageMinParsed != null ? opts.fullPageMinParsed : AGE_STOP_FULL_PAGE_MIN_PARSED;
    var rows = pageRows || [];
    var inRangeRows = [];
    var i;

    if (!cutoff) {
      for (i = 0; i < rows.length; i++) inRangeRows.push(rows[i]);
      return {
        stop: false,
        reason: null,
        inRangeCount: inRangeRows.length,
        outsideCount: 0,
        parsedCount: 0,
        consecutiveOutside: 0,
        inRangeRows: inRangeRows,
      };
    }

    var parsedCount = 0;
    var parsedInside = 0;
    var outsideCount = 0;
    var consecutive = 0;
    var maxConsecutive = 0;

    for (i = 0; i < rows.length; i++) {
      var row = rows[i] || {};
      var applied = row.appliedAt;
      var parsed = parseRelativeToDate(applied, now);
      var within = isWithinCutoff(applied, cutoff, now);
      if (within) {
        inRangeRows.push(row);
      } else {
        outsideCount += 1;
      }
      if (parsed) {
        parsedCount += 1;
        if (within) {
          parsedInside += 1;
          consecutive = 0;
        } else {
          consecutive += 1;
          if (consecutive > maxConsecutive) maxConsecutive = consecutive;
        }
      } else {
        consecutive = 0;
      }
    }

    var reason = null;
    if (maxConsecutive >= consecutiveN) {
      reason = 'consecutive_outside';
    } else if (parsedCount >= fullPageMin && parsedInside === 0) {
      reason = 'page_all_outside';
    }

    return {
      stop: !!reason,
      reason: reason,
      inRangeCount: inRangeRows.length,
      outsideCount: outsideCount,
      parsedCount: parsedCount,
      consecutiveOutside: maxConsecutive,
      inRangeRows: inRangeRows,
    };
  }

  var api = {
    CLOSED_PHRASE: CLOSED_PHRASE,
    UNKNOWN_COMPANY: UNKNOWN_COMPANY,
    AGE_STOP_CONSECUTIVE: AGE_STOP_CONSECUTIVE,
    AGE_STOP_FULL_PAGE_MIN_PARSED: AGE_STOP_FULL_PAGE_MIN_PARSED,
    canonicalText: canonicalText,
    pickAppliedAge: pickAppliedAge,
    parseTrackerRowText: parseTrackerRowText,
    rowDedupeKey: rowDedupeKey,
    resetDedupeCounter: resetDedupeCounter,
    isLocationLike: isLocationLike,
    resolveCompanyAndLocation: resolveCompanyAndLocation,
    parseRelativeToDate: parseRelativeToDate,
    isWithinCutoff: isWithinCutoff,
    pageAgeStopDecision: pageAgeStopDecision,
    ymd: ymd,
  };

  root.BasvuruTrackerParse = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this);

  /* tracker-paginate.js */
/**
 * Pure pagination matchers (no DOM). Used by scrape.js and node tests.
 */
(function (root) {
  'use strict';

  function normLabel(s) {
    return String(s || '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function isDisabledFlag(c) {
    if (!c) return true;
    if (c.disabled) return true;
    if (c.ariaDisabled === true || c.ariaDisabled === 'true') return true;
    return false;
  }

  /** True if this control is a "next page" / ileri control. */
  function isNextLabel(label, text) {
    var L = normLabel(label);
    var T = normLabel(text);
    var either = L || T;
    if (!either) return false;
    if (/^(geri|previous|back)$/i.test(either)) return false;
    if (L === '\u0130leri' || T === '\u0130leri' || L === 'Ileri' || T === 'Ileri') return true;
    if (/^Next$/i.test(L) || /^Next$/i.test(T)) return true;
    if (/^Sonraki$/i.test(L) || /^Sonraki$/i.test(T)) return true;
    if (/^(next|sonraki)\s*(page|sayfa)?$/i.test(either)) return true;
    if (/aria-label/i.test(either)) return false;
    // Short "…ileri" labels (LinkedIn sometimes uses icon+İleri)
    if (either.length <= 14 && /ileri$/i.test(either) && !/sayfa|ana/i.test(either)) return true;
    if (/^(?:go to|view|show)\s+(?:the\s+)?next(?:\s+page)?$/i.test(either)) return true;
    if (/^sonraki\s+sayfa(?:ya|y\u0131)?(?:\s+(?:git|g\u00f6ster|g\u00f6r\u00fcnt\u00fcle))?$/i.test(either)) return true;
    return false;
  }

  /** Numbered page button: "2", "Sayfa 2", "Page 2", aria-label^="Sayfa ". */
  function isPageNumberLabel(label, text, n) {
    var want = String(n);
    var L = normLabel(label);
    var T = normLabel(text);
    if (T === want) {
      if (L && /geri|ileri|previous|next|sonraki/i.test(L) && !new RegExp('\\b' + want + '\\b').test(L)) {
        return false;
      }
      return true;
    }
    // Exact "Sayfa N" / "Page N" (LinkedIn aria-label)
    if (new RegExp('^(?:sayfa|page)\\s*' + want + '$', 'i').test(L)) return true;
    if (new RegExp('^(?:sayfa|page)\\s*' + want + '$', 'i').test(T)) return true;
    if (new RegExp('(?:sayfa|page)\\s*' + want + '\\b', 'i').test(L)) return true;
    if (new RegExp('(?:sayfa|page)\\s*' + want + '\\b', 'i').test(T)) return true;
    return false;
  }

  /** Whole label only: a row's menu button is also called "Daha fazla ...". */
  function isLoadMoreLabel(label, text) {
    return [normLabel(label), normLabel(text)].some(function (s) {
      return (
        /^daha fazla (?:sonu\u00e7 |ilan |i\u015f ilan\u0131 )?(?:g[o\u00f6]ster|y[u\u00fc]kle)$/i.test(s) ||
        /^(?:show|load|see) more(?: (?:results|jobs))?$/i.test(s)
      );
    });
  }

  function isNextTestId(id) {
    return /pagination/i.test(id || '') && /next/i.test(id);
  }

  function isPrevLabel(label, text) {
    return [normLabel(label), normLabel(text)].some(function (s) {
      return /^(?:geri|\u00f6nceki(?: sayfa)?|previous(?: page)?)$/i.test(s);
    });
  }

  /** Cheap label check before any DOM walk; everything else is never clicked. */
  function isPaginationCandidate(label, text, testId) {
    return (
      /pagination/i.test(testId || '') ||
      isNextLabel(label, text) ||
      isPrevLabel(label, text) ||
      isLoadMoreLabel(label, text) ||
      /^(?:(?:sayfa|page)\s*)?\d{1,4}$/i.test(normLabel(label)) ||
      /^(?:(?:sayfa|page)\s*)?\d{1,4}$/i.test(normLabel(text))
    );
  }

  /**
   * Pick next action from a list of control descriptors.
   * @param {Array<{disabled?:boolean,ariaDisabled?:any,label?:string,text?:string,kind?:string}>} controls
   * @param {{currentPage?:number|null}} opts
   * @returns {{type:'next'|'page'|'loadMore', control:object}|null}
   */
  function pickPaginationAction(controls, opts) {
    opts = opts || {};
    var list = controls || [];
    var i;
    var c;

    for (i = 0; i < list.length; i++) {
      c = list[i];
      if (isDisabledFlag(c)) continue;
      if (isNextLabel(c.label, c.text) || isNextTestId(c.testId)) return { type: 'next', control: c };
    }

    var cur = opts.currentPage != null ? Number(opts.currentPage) : null;
    if (cur != null && isFinite(cur) && cur >= 1) {
      var want = cur + 1;
      for (i = 0; i < list.length; i++) {
        c = list[i];
        if (isDisabledFlag(c)) continue;
        if (isPageNumberLabel(c.label, c.text, want)) return { type: 'page', control: c, page: want };
      }
    } else {
      // Prefer page "2" if we don't know current page
      for (i = 0; i < list.length; i++) {
        c = list[i];
        if (isDisabledFlag(c)) continue;
        if (isPageNumberLabel(c.label, c.text, 2)) return { type: 'page', control: c, page: 2 };
      }
    }

    for (i = 0; opts.allowLoadMore !== false && i < list.length; i++) {
      c = list[i];
      if (isDisabledFlag(c)) continue;
      if (isLoadMoreLabel(c.label, c.text)) return { type: 'loadMore', control: c };
    }

    return null;
  }

  /**
   * Extract control descriptors from an HTML fixture string (no DOM needed).
   * Matches button/a tags and elements with role="button" without swallowing nested controls.
   */
  function controlsFromHtmlFixture(html) {
    var s = String(html || '');
    var out = [];

    function pushFromMatch(tag, attrs, inner) {
      var aria = (attrs.match(/\baria-label\s*=\s*["']([^"']*)["']/i) || [])[1] || '';
      var disabled =
        /\bdisabled\b/i.test(attrs) || /\baria-disabled\s*=\s*["']true["']/i.test(attrs);
      var text = String(inner || '')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      out.push({
        tag: tag,
        label: aria,
        text: text,
        disabled: disabled,
        ariaDisabled: /\baria-disabled\s*=\s*["']true["']/i.test(attrs) ? 'true' : 'false',
      });
    }

    var reBtn = /<(button|a)([^>]*)>([\s\S]*?)<\/\1>/gi;
    var m;
    while ((m = reBtn.exec(s))) {
      pushFromMatch(m[1].toLowerCase(), m[2] || '', m[3] || '');
    }

    var reRole = /<(div|li|span)([^>]*\brole\s*=\s*["']button["'][^>]*)>([\s\S]*?)<\/\1>/gi;
    while ((m = reRole.exec(s))) {
      pushFromMatch(m[1].toLowerCase(), m[2] || '', m[3] || '');
    }

    return out;
  }

  var api = {
    normLabel: normLabel,
    isNextLabel: isNextLabel,
    isPageNumberLabel: isPageNumberLabel,
    isLoadMoreLabel: isLoadMoreLabel,
    isPrevLabel: isPrevLabel,
    isPaginationCandidate: isPaginationCandidate,
    pickPaginationAction: pickPaginationAction,
    controlsFromHtmlFixture: controlsFromHtmlFixture,
  };

  root.BasvuruTrackerPaginate = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this);

  /* tracker-hydrate.js */
/**
 * Pure page-hydration helpers (no DOM). Skeleton detection, progressive merge,
 * expected-per-page math. Used by scrape.js and node tests.
 */
(function (root) {
  'use strict';

  var DEFAULT_PAGE_SIZE = 10;

  function isSkeletonClassName(className) {
    var cn = String(className || '');
    if (!cn) return false;
    return /skeleton|ghost|shimmer|placeholder|artdeco-loader|lazy-?load|occludable.*placeholder|jobs-?skeleton|loading-animate|ember-view--loading/i.test(
      cn
    );
  }

  /**
   * @param {{className?:string,hasJobLink?:boolean,hasJobTitleText?:boolean,looksLikeRow?:boolean,skeletonChild?:boolean,emptyGrey?:boolean}} d
   */
  function isSkeletonRowDescriptor(d) {
    if (!d) return true;
    if (isSkeletonClassName(d.className)) return true;
    if (d.skeletonChild) return true;
    if (d.emptyGrey) return true;
    if (d.looksLikeRow && d.hasJobLink === false) return true;
    if (d.hasJobLink && d.hasJobTitleText === false) return true;
    return false;
  }

  function rowMergeKey(row) {
    if (!row) return null;
    if (row.jobId) {
      var applied = row.appliedAt ? String(row.appliedAt).replace(/\s+/g, ' ').trim() : '';
      return applied ? 'id:' + String(row.jobId) + '|' + applied : 'id:' + String(row.jobId);
    }
    if (row.jobUrl) return 'url:' + String(row.jobUrl);
    if (row._orphan || (!row.jobId && (row.jobTitle || row.company))) {
      return (
        'syn:' +
        (row.company || '') +
        '|' +
        (row.jobTitle || '') +
        '|' +
        (row.appliedAt || '') +
        '|' +
        (row._pageIndex != null ? String(row._pageIndex) : '')
      );
    }
    return null;
  }

  function pickDefined(src) {
    var out = {};
    if (!src) return out;
    var keys = Object.keys(src);
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      var v = src[k];
      if (v != null && v !== '') out[k] = v;
    }
    return out;
  }

  /**
   * Merge a hydrated row into a per-page map keyed by jobId/url.
   * Later non-empty fields overwrite empties.
   */
  function mergeHydratedRow(map, row) {
    map = map || Object.create(null);
    var key = rowMergeKey(row);
    if (!key) return map;
    var prev = map[key];
    if (!prev) {
      map[key] = row;
      return map;
    }
    map[key] = Object.assign({}, prev, pickDefined(row));
    return map;
  }

  function hydratedCount(map) {
    if (!map) return 0;
    return Object.keys(map).length;
  }

  function hydratedRows(map) {
    if (!map) return [];
    return Object.keys(map).map(function (k) {
      return map[k];
    });
  }

  /**
   * How many rows we expect on this page given tracker total + collected so far.
   * @returns {{expected:number,isLastPage:boolean,remaining:number|null,pageSize:number}}
   */
  function expectedRowsForPage(opts) {
    opts = opts || {};
    var pageSize = opts.pageSize != null ? Number(opts.pageSize) : DEFAULT_PAGE_SIZE;
    if (!isFinite(pageSize) || pageSize < 1) pageSize = DEFAULT_PAGE_SIZE;
    var total = opts.totalExpected;
    var collected = opts.collectedSoFar != null ? Number(opts.collectedSoFar) : 0;
    if (collected < 0 || !isFinite(collected)) collected = 0;

    if (total == null || !isFinite(total) || total <= 0) {
      return { expected: pageSize, isLastPage: false, remaining: null, pageSize: pageSize };
    }
    var remaining = Math.max(0, Math.floor(total) - collected);
    var expected = Math.min(pageSize, remaining);
    return {
      expected: expected,
      isLastPage: remaining <= pageSize,
      remaining: remaining,
      pageSize: pageSize,
    };
  }

  /** Flag page only when short of expected AND not the last page. */
  function shouldFlagPageIncomplete(opts) {
    opts = opts || {};
    if (opts.isLastPage) return false;
    var expected = opts.expected != null ? Number(opts.expected) : 0;
    var got = opts.got != null ? Number(opts.got) : 0;
    if (!isFinite(expected) || expected <= 0) return false;
    return got < expected;
  }

  /**
   * Whether hydration can stop for this page.
   * Once we have `expected` hydrated rows, stop even if decorative skeleton nodes remain
   * (false-positive skeleton detection used to stall forever at "10/10").
   */
  function isHydrationComplete(opts) {
    opts = opts || {};
    var hydrated = opts.hydrated != null ? Number(opts.hydrated) : 0;
    var expected = opts.expected != null ? Number(opts.expected) : DEFAULT_PAGE_SIZE;
    var skel = opts.skeletonsRemaining != null ? Number(opts.skeletonsRemaining) : 0;
    var stable = opts.stableTicks != null ? Number(opts.stableTicks) : 0;
    var needStable = opts.maxStableTicks != null ? Number(opts.maxStableTicks) : 3;

    if (expected <= 0) return true;
    // LinkedIn empty state ("Eşleşme yok") with zero rows — stop, do not wait out the timeout.
    if (opts.emptyState && hydrated === 0) return true;
    // Full page collected → done (do not wait for skeleton count to hit 0)
    if (hydrated >= expected) return true;
    // Last page / no more rows: stable even if short
    if (opts.isLastPage && skel <= 0 && stable >= needStable && hydrated > 0) return true;
    if (opts.noNextControl && skel <= 0 && stable >= needStable && hydrated > 0) return true;
    // Stable short page with no skeletons
    if (skel <= 0 && stable >= needStable && hydrated > 0 && hydrated >= Math.min(expected, 3)) {
      return true;
    }
    return false;
  }

  /**
   * Commit rows into a global collection (dedupe). Used by scrape + tests.
   * @returns {number} newly added count
   */
  function commitRowsToCollection(ctx, rows) {
    ctx = ctx || {};
    var all = ctx.all || (ctx.all = []);
    var seen = ctx.seen || (ctx.seen = Object.create(null));
    var feed = ctx.feed || null;
    var keyFn =
      ctx.keyFn ||
      function (row) {
        if (row && row.jobId) return 'id:' + String(row.jobId);
        if (row && row.jobUrl) return 'url:' + String(row.jobUrl);
        return null;
      };
    var added = 0;
    var list = rows || [];
    for (var i = 0; i < list.length; i++) {
      var row = list[i];
      if (!row || (!row.jobTitle && !row.jobId)) continue;
      var key = keyFn(row);
      if (!key || seen[key]) continue;
      seen[key] = true;
      all.push(row);
      if (feed) feed.push(row);
      added += 1;
      if (typeof ctx.onItem === 'function') ctx.onItem(row, { count: all.length });
    }
    return added;
  }

  /**
   * Integration-style page-read loop: progressive hydrate + immediate commit.
   * @param {{pages:Array<Array<object>>, expectedPerPage?:number, sleep?:function, onStatus?:function, onItem?:function, hydrateDelayMs?:number}} opts
   */
  async function runPageReadLoop(opts) {
    opts = opts || {};
    var pages = opts.pages || [];
    var expectedPerPage = opts.expectedPerPage != null ? opts.expectedPerPage : DEFAULT_PAGE_SIZE;
    var delay = opts.hydrateDelayMs != null ? opts.hydrateDelayMs : 0;
    var sleepFn =
      opts.sleep ||
      function (ms) {
        return new Promise(function (r) {
          setTimeout(r, ms);
        });
      };
    var ctx = { all: [], seen: Object.create(null), feed: [], onItem: opts.onItem, keyFn: opts.keyFn };
    var pageStats = [];

    for (var p = 0; p < pages.length; p++) {
      var pageRows = pages[p] || [];
      var pageMap = Object.create(null);
      var pageNum = p + 1;
      for (var i = 0; i < pageRows.length; i++) {
        if (delay > 0) await sleepFn(delay);
        mergeHydratedRow(pageMap, pageRows[i]);
        // Progressive commit as each row hydrates
        commitRowsToCollection(ctx, [pageRows[i]]);
        if (typeof opts.onStatus === 'function') {
          opts.onStatus({
            page: pageNum,
            hydrated: hydratedCount(pageMap),
            expected: expectedPerPage,
            total: ctx.all.length,
          });
        }
        if (hydratedCount(pageMap) >= expectedPerPage) break;
      }
      // Flush any remaining in map (idempotent via seen)
      commitRowsToCollection(ctx, hydratedRows(pageMap));
      pageStats.push({
        page: pageNum,
        got: hydratedCount(pageMap),
        expected: expectedPerPage,
        cumulative: ctx.all.length,
      });
    }

    return {
      rows: ctx.all.slice(),
      feed: ctx.feed.slice(),
      total: ctx.all.length,
      pageStats: pageStats,
    };
  }

  /**
   * Page shows LinkedIn's empty list ("Eşleşme yok" / "No matches") and zero rows.
   * Finish the scan and open results instead of waiting for a page that will not load.
   */
  function shouldStopOnEmptyPage(opts) {
    opts = opts || {};
    if (!opts.emptyState) return false;
    var got = opts.got != null ? Number(opts.got) : opts.hydrated != null ? Number(opts.hydrated) : 0;
    if (!isFinite(got)) got = 0;
    return got === 0;
  }

  function shouldRetryPageRead(opts) {
    opts = opts || {};
    if (opts.emptyState) return false;
    if (opts.retried) return false;
    var got = opts.got != null ? Number(opts.got) : 0;
    var expected = opts.expected != null ? Number(opts.expected) : DEFAULT_PAGE_SIZE;
    if (expected <= 0) return false;
    return got < expected;
  }

  /** "Başvuruldu · 683" / "Applied (1,234)" */
  function parseAppliedCountFromChipText(text) {
    var s = String(text || '').replace(/\s+/g, ' ').trim();
    // "1.234" / "1,234" are thousands. A number followed by a word is an age ("Applied 2 weeks ago").
    var m = s.match(
      /(?:Ba\u015fvuruldu|Applied)\s*[\u00b7\u2022.:(\-]?\s*(\d{1,3}(?:[.,]\d{3})+|\d{1,6})(?![.,]?\d|\s*[a-z\u00e7\u011f\u0131\u00f6\u015f\u00fc])/i
    );
    if (!m) return null;
    var n = parseInt(m[1].replace(/[.,]/g, ''), 10);
    return isFinite(n) && n >= 0 ? n : null;
  }

  function formatScanProgress(collected, totalExpected) {
    var c = collected != null ? Number(collected) : 0;
    if (!isFinite(c) || c < 0) c = 0;
    if (totalExpected != null && isFinite(totalExpected) && totalExpected > 0) {
      return c + ' / ' + Math.floor(totalExpected);
    }
    return String(c);
  }

  /**
   * End-of-scan message when short of tracker total.
   * @param {number[]} incompletePages
   */
  function formatIncompleteEnd(collected, totalExpected, incompletePages) {
    var base = formatScanProgress(collected, totalExpected);
    if (totalExpected == null || !isFinite(totalExpected) || collected >= totalExpected) {
      return base;
    }
    var pages = (incompletePages || []).filter(function (p) {
      return p != null && isFinite(p);
    });
    if (pages.length) {
      return base + ' \u2014 okunamayan sayfalar: ' + pages.join(', ');
    }
    return base + ' \u2014 baz\u0131 ba\u015fvurular okunamad\u0131';
  }

  var api = {
    DEFAULT_PAGE_SIZE: DEFAULT_PAGE_SIZE,
    isSkeletonClassName: isSkeletonClassName,
    isSkeletonRowDescriptor: isSkeletonRowDescriptor,
    rowMergeKey: rowMergeKey,
    mergeHydratedRow: mergeHydratedRow,
    hydratedCount: hydratedCount,
    hydratedRows: hydratedRows,
    expectedRowsForPage: expectedRowsForPage,
    shouldFlagPageIncomplete: shouldFlagPageIncomplete,
    isHydrationComplete: isHydrationComplete,
    shouldStopOnEmptyPage: shouldStopOnEmptyPage,
    shouldRetryPageRead: shouldRetryPageRead,
    commitRowsToCollection: commitRowsToCollection,
    runPageReadLoop: runPageReadLoop,
    parseAppliedCountFromChipText: parseAppliedCountFromChipText,
    formatScanProgress: formatScanProgress,
    formatIncompleteEnd: formatIncompleteEnd,
  };

  root.BasvuruTrackerHydrate = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this);

  /* festive.js */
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

  /* scrape-panel-ui.js */
/**
 * Scan-panel presentation helpers. DOM wiring stays in scrape.js;
 * colors and Inter Tight mirror tokens.css. The panel lives in a shadow root,
 * so font files are loaded with chrome.runtime.getURL (see manifest
 * web_accessible_resources). The panel stays light even on a dark LinkedIn page.
 * It is docked to the right edge, under LinkedIn's top menu, and cannot be moved.
 */
(function (root) {
  'use strict';

  function shouldShowGoToResults(state) {
    var s = state || {};
    if (s.scanning) return false;
    if (s.failed && !s.hasSnapshot) return false;
    return !!s.hasSnapshot;
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /**
   * Internal end reasons must never reach the status line.
   * Returns a Turkish phrase only for codes we explicitly translate;
   * unknown codes (including reached_total) become an empty string.
   */
  function humanEndReason(code) {
    if (code == null || code === '') return '';
    var known = {
      reached_total: '',
      done: '',
      no_next_button: '',
      no_matches: '',
      outside_range: '',
      max_pages: '',
      no_rows: '',
      no_new_rows: '',
      next_disabled: '',
      next_click_failed: '',
      list_unchanged: '',
      initial_blob: '',
      replay_error: '',
      no_capture: '',
      low_yield: '',
    };
    var key = String(code);
    if (Object.prototype.hasOwnProperty.call(known, key)) return known[key];
    if (/^[a-z0-9_]+$/i.test(key)) return '';
    return '';
  }

  function shouldCollapseOnMount(_opts) {
    // In-page launcher pill is retired. Reopen only from the toolbar popup.
    return false;
  }

  function phaseLabel(phase) {
    if (phase === 'scanning') return 'Taranıyor';
    if (phase === 'done') return 'Tamamlandı';
    if (phase === 'stopped') return 'Durduruldu';
    if (phase === 'error') return 'Sorun';
    return 'Hazır';
  }

  function channel(c) {
    c = Number(c) / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }

  function parseRgb(str) {
    var m = String(str || '').match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?/);
    if (!m) return null;
    return { r: +m[1], g: +m[2], b: +m[3], a: m[4] == null ? 1 : +m[4] };
  }

  function isDarkRgb(rgb) {
    if (!rgb || rgb.a === 0) return null;
    var L = 0.2126 * channel(rgb.r) + 0.7152 * channel(rgb.g) + 0.0722 * channel(rgb.b);
    return L < 0.45;
  }

  function readHostTheme(doc) {
    if (!doc || !doc.documentElement) return 'light';
    var cls =
      String(doc.documentElement.className || '') +
      ' ' +
      String((doc.body && doc.body.className) || '');
    var view = doc.defaultView;
    if (view && typeof view.getComputedStyle === 'function') {
      var nodes = [doc.body, doc.documentElement];
      var i;
      for (i = 0; i < nodes.length; i++) {
        if (!nodes[i]) continue;
        var dark = isDarkRgb(parseRgb(view.getComputedStyle(nodes[i]).backgroundColor));
        if (dark === true) return 'dark';
        if (dark === false) return 'light';
      }
    }
    if (/theme--dark|theme-dark|\bdark-theme\b/i.test(cls)) return 'dark';
    try {
      if (view && view.matchMedia && view.matchMedia('(prefers-color-scheme: dark)').matches) return 'dark';
    } catch (_) {}
    return 'light';
  }

  // LinkedIn sets box model, padding and white-space on the light-DOM host.
  // Those author !important rules beat :host, so the lock has to be inline.
  function setImp(el, prop, value) {
    if (!el || !el.style || typeof el.style.setProperty !== 'function') return;
    el.style.setProperty(prop, value, 'important');
  }

  function lockHostBox(panel) {
    if (!panel || !panel.style || typeof panel.style.setProperty !== 'function') return;
    // LinkedIn author !important rules beat :host. Inline important keeps the
    // panel fixed and above the jobs-tracker scaffold.
    setImp(panel, 'position', 'fixed');
    setImp(panel, 'z-index', '2147483646');
    setImp(panel, 'display', 'flex');
    setImp(panel, 'box-sizing', 'border-box');
    setImp(panel, 'margin', '0');
    setImp(panel, 'padding', '0');
    setImp(panel, 'min-width', '0');
    setImp(panel, 'white-space', 'normal');
  }

  function watchHostTheme(panel, doc) {
    if (!panel) return;
    lockHostBox(panel);
    function apply() {
      panel.removeAttribute('data-theme');
    }
    apply();
    installPanel(panel, doc);
    if (panel.__btThemeWatch || typeof MutationObserver === 'undefined' || !doc) return;
    panel.__btThemeWatch = true;
    var obs = new MutationObserver(apply);
    obs.observe(doc.documentElement, { attributes: true, attributeFilter: ['class'] });
    if (doc.body) obs.observe(doc.body, { attributes: true, attributeFilter: ['class'] });
  }

  var PANEL_WIDTH = 336;
  var NAV_SELECTORS = [
    'header.global-nav',
    '#global-nav',
    '.global-nav',
    'header[role="banner"]',
    '[data-bt-topnav]',
  ];

  function formatRunningLabel(text) {
    var t = String(text || '').trim();
    if (/^Çalışıyor(?:\.{2,}|…)$/.test(t)) return 'Taranıyor…';
    return t;
  }

  /** Positive finite totals are known. null, undefined, 0, NaN and "null" are not. */
  function parseKnownTotal(total) {
    if (total == null) return null;
    if (typeof total === 'string') {
      var token = total.trim().toLowerCase();
      if (!token || token === 'null' || token === 'undefined' || token === 'nan') return null;
      total = Number(token);
    }
    var n = Number(total);
    if (!isFinite(n) || n <= 0) return null;
    return Math.floor(n);
  }

  function readTotalField(obj) {
    if (!obj || typeof obj !== 'object') return { provided: false, value: undefined };
    if ('total' in obj) return { provided: true, value: obj.total };
    if ('totalExpected' in obj) return { provided: true, value: obj.totalExpected };
    return { provided: false, value: undefined };
  }

  var MODE_PREFIX_RE = /(?:Sayfa sayfa tarama|Sayfa modu|Hızlı tarama|Hızlı mod(?:\s*\([^)]*\))?)\s*·\s*/gi;

  function cleanJoins(text) {
    return String(text || '')
      .replace(/\s*·\s*·\s*/g, ' · ')
      .replace(/^\s*·\s*/, '')
      .replace(/\s*·\s*$/, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }

  function explicitScanMode(obj) {
    if (!obj || typeof obj !== 'object') return '';
    if (obj.mode === 'api' || obj.mode === 'page') return obj.mode;
    return '';
  }

  function detectScanMode(text, meta) {
    var explicit = explicitScanMode(meta);
    if (explicit) return explicit;
    var raw = String(text || '');
    if (/^\s*(?:Hızlı tarama|Hızlı mod)\b/i.test(raw)) return 'api';
    if (/^\s*(?:Sayfa modu|Sayfa sayfa tarama)\b/i.test(raw) || /\d+\.\s*sayfa/i.test(raw)) return 'page';
    return '';
  }

  /** Explicit api|page on the message wins, then the second argument. Anything else is ignored. */
  function modeSource(raw, meta) {
    if (explicitScanMode(raw)) return raw;
    if (explicitScanMode(meta)) return meta;
    if (meta && typeof meta === 'object') return meta;
    if (raw && typeof raw === 'object') return raw;
    return null;
  }

  /**
   * Progress line keeps the scan mode in plain language.
   * API: "Hızlı tarama · 20 başvuru okundu"
   * Page: "Sayfa sayfa tarama · 2. sayfa · 20 başvuru okundu"
   * "/ N" only when the total is a finite number greater than 0.
   * raw may be a string or { text, count, total, mode }.
   * mode is used only when it is exactly 'api' or 'page'.
   * Any other value, including 'dom', falls back to the text
   * ("Hızlı tarama" / "Hızlı mod" / "Sayfa modu" / "N. sayfa").
   */
  function formatPanelStatus(raw, meta) {
    var text = '';
    var count = null;
    var totalInfo = { provided: false, value: undefined };
    if (raw && typeof raw === 'object') {
      text = String(raw.text != null ? raw.text : raw.message != null ? raw.message : raw.status != null ? raw.status : '');
      if (raw.count != null && raw.count !== '') count = Number(raw.count);
      totalInfo = readTotalField(raw);
    } else {
      text = String(raw == null ? '' : raw);
    }
    if (meta && typeof meta === 'object') {
      if (meta.count != null && meta.count !== '') count = Number(meta.count);
      var fromMeta = readTotalField(meta);
      if (fromMeta.provided) totalInfo = fromMeta;
    }
    var scanMode = detectScanMode(text, modeSource(raw, meta));
    text = text.replace(/\s+/g, ' ').trim();
    text = text.replace(MODE_PREFIX_RE, '');
    text = cleanJoins(text);

    var pageNum = '';
    if (scanMode !== 'api') {
      var pageMatch = text.match(/(\d+)\.\s*sayfa(?:\s+taranıyor)?/i);
      if (pageMatch) {
        pageNum = pageMatch[1];
        text = cleanJoins(text.replace(pageMatch[0], ''));
        if (!scanMode) scanMode = 'page';
      }
    }

    var slash = text.match(/(\d+)\s*\/\s*(null|undefined|nan|\d+)/i);
    if ((count == null || !isFinite(count)) && slash) count = parseInt(slash[1], 10);
    if (count != null && isFinite(count)) count = Math.max(0, Math.floor(count));
    else count = null;

    var known = totalInfo.provided ? parseKnownTotal(totalInfo.value) : slash ? parseKnownTotal(slash[2]) : null;
    if (known != null && count != null && known < count) known = null;

    if (known != null) {
      var shown = count != null ? count : known;
      var label = shown + ' / ' + known;
      if (slash) text = text.replace(slash[0], label);
      else if (!new RegExp('(?:^|\\s)' + shown + '\\s*/\\s*' + known + '(?:\\s|$)').test(text)) {
        text = text ? text + ' · ' + label : label;
      }
    } else {
      if (slash && count != null) text = text.replace(slash[0], count + ' başvuru okundu');
      else if (count != null && /^\d+$/.test(text)) text = count + ' başvuru okundu';
      else text = text.replace(/(\d+)\s+başvuru(?!\s+okundu)\b/gi, '$1 başvuru okundu');
      if (count != null && count > 0 && !/başvuru okundu/.test(text)) {
        text = text ? text + ' · ' + count + ' başvuru okundu' : count + ' başvuru okundu';
      }
    }
    text = cleanJoins(text);

    var parts = [];
    if (scanMode === 'api') parts.push('Hızlı tarama');
    else if (scanMode === 'page') parts.push('Sayfa sayfa tarama');
    if (scanMode === 'page' && pageNum) parts.push(pageNum + '. sayfa');
    if (text) parts.push(text);
    return {
      text: parts.join(' · '),
      knownTotal: known != null,
      scanMode: scanMode,
    };
  }

  function formatMiniStatus(text) {
    var full = String(text || '').trim();
    var short = full.replace(/^(?:Hızlı tarama|Sayfa sayfa tarama)\s*·\s*/i, '').trim();
    return short || full;
  }

  function rememberScanMode(panel, mode) {
    if (!panel) return;
    if (mode === 'api' || mode === 'page') panel.setAttribute('data-scan-mode', mode);
    else panel.removeAttribute('data-scan-mode');
  }

  function externalLinkRel() {
    return 'noopener noreferrer';
  }

  function statusFromElement(el) {
    if (!el) return formatPanelStatus('');
    if (el.hasAttribute('data-total')) {
      var raw = el.getAttribute('data-total');
      var total = raw == null || raw === '' || raw === 'null' || raw === 'undefined' ? null : raw;
      return formatPanelStatus(el.textContent, { total: total });
    }
    return formatPanelStatus(el.textContent);
  }

  function shadowQuery(panel, sel) {
    if (!panel) return null;
    var root = panel.shadowRoot || panel;
    return root.querySelector(sel);
  }

  function measureNavBottom(doc, view) {
    var vh = (view && view.innerHeight) || 800;
    var best = 0;
    var i;
    var j;
    for (i = 0; i < NAV_SELECTORS.length; i++) {
      var nodes = doc.querySelectorAll(NAV_SELECTORS[i]);
      for (j = 0; j < nodes.length; j++) {
        var r = nodes[j].getBoundingClientRect();
        if (r.height < 20 || r.bottom <= 0 || r.top > 80) continue;
        if (r.bottom > best && r.bottom < vh * 0.5) best = r.bottom;
      }
    }
    return best || 52;
  }

  /** Dock to the right edge. Minimized, it is a small box in the same corner. */
  function layoutPanel(panel) {
    if (!panel || !panel.ownerDocument) return;
    var doc = panel.ownerDocument;
    var view = doc.defaultView || root;
    setImp(panel, 'top', Math.round(measureNavBottom(doc, view)) + 'px');
    setImp(panel, 'right', '0');
    setImp(panel, 'left', 'auto');
    setImp(panel, 'bottom', panel.classList.contains('bsp-min') ? 'auto' : '0');
    setImp(panel, 'width', PANEL_WIDTH + 'px');
    setImp(panel, 'max-width', '100vw');
    setImp(panel, 'height', 'auto');
    setImp(panel, 'max-height', 'none');
  }

  function setMinimized(panel, on) {
    if (!panel) return;
    panel.classList.toggle('bsp-min', !!on);
    var expanded = !on;
    var buttons = [];
    var a = shadowQuery(panel, '#basvuru-scrape-min');
    var b = shadowQuery(panel, '#basvuru-scrape-expand');
    if (a) buttons.push(a);
    if (b) buttons.push(b);
    var i;
    for (i = 0; i < buttons.length; i++) {
      buttons[i].setAttribute('aria-expanded', expanded ? 'true' : 'false');
      buttons[i].setAttribute('aria-label', expanded ? 'Küçült' : 'Genişlet');
    }
    layoutPanel(panel);
  }

  function bindRewriter(el, format, emphasize) {
    if (!el || typeof MutationObserver === 'undefined') {
      if (el) {
        var once = format(el.textContent);
        if (once !== el.textContent) el.textContent = once;
        if (emphasize) paintCounts(el);
      }
      return;
    }
    var lock = false;
    function paint() {
      if (lock) return;
      var next = format(el.textContent);
      lock = true;
      if (next !== el.textContent) el.textContent = next;
      if (emphasize) paintCounts(el);
      lock = false;
    }
    paint();
    var mo = new MutationObserver(paint);
    mo.observe(el, { characterData: true, subtree: true, childList: true });
  }

  function syncMini(panel) {
    var phase = shadowQuery(panel, '#basvuru-scrape-phase');
    var phaseMini = shadowQuery(panel, '#basvuru-scrape-phase-mini');
    if (phase && phaseMini && phaseMini.textContent !== phase.textContent) phaseMini.textContent = phase.textContent;
    var status = shadowQuery(panel, '#basvuru-scrape-status');
    var statusMini = shadowQuery(panel, '#basvuru-scrape-status-mini');
    if (status && statusMini) {
      var mini = formatMiniStatus(status.textContent);
      if (statusMini.textContent !== mini) statusMini.textContent = mini;
      paintCounts(statusMini);
    }
    var bar = shadowQuery(panel, '#basvuru-scrape-bar');
    var barMini = shadowQuery(panel, '#basvuru-scrape-bar-mini');
    if (bar && barMini && barMini.style.width !== bar.style.width) barMini.style.width = bar.style.width;
    var prog = shadowQuery(panel, '#basvuru-scrape-progress');
    var progMini = shadowQuery(panel, '#basvuru-scrape-progress-mini');
    if (prog && progMini) {
      progMini.classList.toggle('is-indeterminate', prog.classList.contains('is-indeterminate'));
    }
  }

  function applyProgressMode(panel) {
    var statusEl = shadowQuery(panel, '#basvuru-scrape-status');
    var prog = shadowQuery(panel, '#basvuru-scrape-progress');
    var rootEl = shadowQuery(panel, '.bsp-root');
    if (!statusEl || !prog) return;
    var formatted = statusFromElement(statusEl);
    rememberScanMode(panel, formatted.scanMode);
    var phase = rootEl ? rootEl.getAttribute('data-phase') : '';
    var scanning = phase === 'scanning' || /taranıyor/i.test(formatted.text);
    var indeterminate = scanning && !formatted.knownTotal;
    prog.classList.toggle('is-indeterminate', indeterminate);
    if (indeterminate) prog.removeAttribute('aria-valuenow');
    syncMini(panel);
  }

  function festive() {
    var F = globalThis.BasvuruFestive;
    return F && F.active() ? F : null;
  }

  function festiveHtml() {
    var F = festive();
    return F ? '<div class="bsp-fest">' + F.scene() + '<p>Yeni yılda bol dönüşlü başvurular.</p></div>' : '';
  }

  /** Shown one at a time while a scan runs. */
  var JOKES = [
    'Size dönmeyen İK personellerini ve firmaları ayıklıyoruz…',
    '“Size en kısa sürede dönüş yapacağız” diyenleri takvimde arıyoruz…',
    'CV’ni indirip ortadan kaybolanların izini sürüyoruz…',
    '“Başvurunuz bizim için değerli” cümlesinin değerini hesaplıyoruz…',
    'Junior ilanında 5 yıl deneyim isteyenleri kenara not ediyoruz…',
    '“Rekabetçi maaş” yazıp rakam yazmayanları sayıyoruz…',
    'Aynı ilanı dördüncü kez yayınlayanlara selam gönderiyoruz…',
    '“Dinamik ekip” ifadesinin mesai karşılığını araştırıyoruz…',
    '“Biz bir aileyiz” diyen firmalarda miras durumunu soruyoruz…',
    'Otomatik ret maillerindeki duyguyu ölçüyoruz… Sonuç: sıfır.',
    'Görüldü atan firmaları tek sıra hâlinde diziyoruz…',
    'CV yükletip aynı bilgileri forma tekrar yazdıranları unutmuyoruz…',
    '“Esnek çalışma saatleri” hangi yöne esniyor, bakıyoruz…',
    'Pozisyonu dondurup buzluğu açık unutanları arıyoruz…',
    'Sekizinci mülakat aşamasında final boss var mı, kontrol ediyoruz…',
    '“Ufak bir case study” diye gelen üç haftalık projeyi tartıyoruz…',
    'Ofiste meyve var diye zam yapmayanları işaretliyoruz…',
    '“Uzaktan” yazıp haftada beş gün ofise çağıranları buluyoruz…',
    'Ghosting’in Türkçesini arıyoruz… Bulduk: “Değerlendirme süreci devam ediyor.”',
    'Bu kadar başvuruyu elle saysan parmakların istifa ederdi…',
    'Kahveni al, bu kısım bizde. Sen yeterince form doldurdun…',
    'Seni kaçıran firmalar için küçük bir pişmanlık listesi hazırlıyoruz…',
  ];
  var JOKE_MS = 6000;

  /** Start on "scanning", stop on every other phase. Shuffled, so each scan reads differently. */
  function setJokes(panel, on) {
    var box = shadowQuery(panel, '#basvuru-scrape-joke');
    if (!panel || !box) return;
    if (!on) {
      clearInterval(panel.__btJokeTimer);
      panel.__btJokeTimer = null;
      return;
    }
    if (panel.__btJokeTimer) return;
    var F = festive();
    var order = JOKES.concat(F ? F.JOKES : []).map(function (text) { return { text: text, k: Math.random() }; })
      .sort(function (a, b) { return a.k - b.k; });
    var i = 0;
    function next() {
      if (!panel.isConnected) return setJokes(panel, false);
      var line = document.createElement('span');
      line.textContent = order[i++ % order.length].text;
      box.replaceChildren(line);
    }
    next();
    panel.__btJokeTimer = setInterval(next, JOKE_MS);
  }

  function fixBlankLinks(panel) {
    var scope = panel.shadowRoot || panel;
    var links = scope.querySelectorAll('a[target="_blank"]');
    var i;
    for (i = 0; i < links.length; i++) links[i].setAttribute('rel', externalLinkRel());
  }

  function installPanel(panel, doc) {
    if (!panel) return;
    if (panel.__btPanelInstalled) return;
    panel.__btPanelInstalled = true;
    doc = doc || panel.ownerDocument;
    panel.setAttribute('lang', 'tr');
    panel.setAttribute('aria-label', 'Başvuru İstatistikleri');
    fixBlankLinks(panel);
    var minBtn = shadowQuery(panel, '#basvuru-scrape-min');
    var expBtn = shadowQuery(panel, '#basvuru-scrape-expand');
    function toggleMin() {
      setMinimized(panel, !panel.classList.contains('bsp-min'));
    }
    if (minBtn) minBtn.addEventListener('click', toggleMin);
    if (expBtn) expBtn.addEventListener('click', toggleMin);
    ensureDocumentFonts(doc);
    bindRewriter(shadowQuery(panel, '#basvuru-scrape-status'), function () {
      return statusFromElement(shadowQuery(panel, '#basvuru-scrape-status')).text;
    }, true);
    bindRewriter(shadowQuery(panel, '#basvuru-scrape-start'), formatRunningLabel);
    var statusEl = shadowQuery(panel, '#basvuru-scrape-status');
    if (statusEl && typeof MutationObserver !== 'undefined') {
      var statusMo = new MutationObserver(function () {
        applyProgressMode(panel);
        syncMini(panel);
      });
      statusMo.observe(statusEl, { characterData: true, subtree: true, childList: true });
    }
    var phaseEl = shadowQuery(panel, '#basvuru-scrape-phase');
    if (phaseEl && typeof MutationObserver !== 'undefined') {
      var phaseMo = new MutationObserver(function () {
        syncMini(panel);
        applyProgressMode(panel);
      });
      phaseMo.observe(phaseEl, { characterData: true, subtree: true, childList: true });
    }
    var bar = shadowQuery(panel, '#basvuru-scrape-bar');
    if (bar && typeof MutationObserver !== 'undefined') {
      var barMo = new MutationObserver(function () {
        syncMini(panel);
      });
      barMo.observe(bar, { attributes: true, attributeFilter: ['style'] });
    }
    applyProgressMode(panel);
    syncMini(panel);
    if (typeof MutationObserver !== 'undefined') {
      var classMo = new MutationObserver(function () {
        if (panel.classList.contains('bsp-collapsed')) panel.__btWasCollapsed = true;
        else if (panel.__btWasCollapsed) {
          panel.__btWasCollapsed = false;
          if (panel.classList.contains('bsp-min')) panel.classList.remove('bsp-min');
          setMinimized(panel, false);
        }
        layoutPanel(panel);
      });
      classMo.observe(panel, { attributes: true, attributeFilter: ['class'] });
    }
    var view = doc && doc.defaultView;
    if (view) view.addEventListener('resize', function () { layoutPanel(panel); });
    layoutPanel(panel);
  }

  function iconButton(id, label, expanded, glyph) {
    return (
      '<button type="button" class="bsp-icon" id="' +
      id +
      '" aria-label="' +
      label +
      '"' +
      (expanded == null ? '' : ' aria-expanded="' + (expanded ? 'true' : 'false') + '"') +
      '><span aria-hidden="true">' +
      glyph +
      '</span></button>'
    );
  }

  function panelInnerHtml(opts) {
    opts = opts || {};
    return (
      '<div class="bsp-mini">' +
      '<div class="bsp-mini-top">' +
      '<div class="bsp-title">Başvuru İstatistikleri</div>' +
      '<span class="bsp-phase" id="basvuru-scrape-phase-mini">Hazır</span>' +
      iconButton('basvuru-scrape-expand', 'Genişlet', false, '▢') +
      '</div>' +
      '<div class="bsp-mini-status" id="basvuru-scrape-status-mini"></div>' +
      '<div class="bsp-bar bsp-bar-mini" id="basvuru-scrape-progress-mini" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-label="Tarama ilerlemesi"><div id="basvuru-scrape-bar-mini" class="bsp-bar-fill"></div></div>' +
      '<button id="basvuru-scrape-stop-mini" type="button" class="bsp-stop" hidden>Durdur</button>' +
      '</div>' +
      '<div class="bsp-body">' +
      '<div class="bsp-head">' +
      '<div class="bsp-title" id="basvuru-scrape-title">Başvuru İstatistikleri</div>' +
      '<span class="bsp-phase" id="basvuru-scrape-phase">Hazır</span>' +
      iconButton('basvuru-scrape-min', 'Küçült', true, '–') +
      iconButton('basvuru-scrape-close', 'Kapat', null, '×') +
      '</div>' +
      '<div class="bsp-field">' +
      '<label class="bsp-range-label" for="basvuru-scrape-range">Zaman aralığı</label>' +
      '<select id="basvuru-scrape-range" class="bsp-range">' +
      (opts.rangeOptionsHtml || '') +
      '</select>' +
      '</div>' +
      '<div class="bsp-hero">' +
      '<div id="basvuru-scrape-pct" class="bsp-pct" aria-hidden="true">%0</div>' +
      '<div class="bsp-bar" id="basvuru-scrape-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" aria-label="Tarama ilerlemesi"><div id="basvuru-scrape-bar" class="bsp-bar-fill"></div></div>' +
      '<div id="basvuru-scrape-status" class="bsp-status" role="status" aria-live="polite"></div>' +
      '<div id="basvuru-scrape-joke" class="bsp-joke" aria-hidden="true"></div>' +
      festiveHtml() +
      '</div>' +
      '<div id="basvuru-scrape-keepopen" class="bsp-keepopen" hidden></div>' +
      '<div class="bsp-actions">' +
      '<button id="basvuru-scrape-stop" type="button" class="bsp-stop" hidden>Durdur</button>' +
      '<button id="basvuru-scrape-results" type="button" class="bsp-results" hidden>Sonuçlarım</button>' +
      '<button id="basvuru-scrape-start" type="button" class="bsp-start">Başlat</button>' +
      '</div>' +
      (opts.creditHtml || '') +
      '</div>'
    );
  }

  var FONT_LATIN_EXT =
    'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF';
  var FONT_LATIN =
    'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD';

  function fontFileUrl(name) {
    try {
      if (typeof chrome !== 'undefined' && chrome.runtime && typeof chrome.runtime.getURL === 'function') {
        return chrome.runtime.getURL('fonts/' + name);
      }
    } catch (e) {}
    return 'fonts/' + name;
  }

  function fontFaceCss() {
    var weights = [400, 500, 600, 700];
    var css = '';
    var i;
    for (i = 0; i < weights.length; i++) {
      var w = weights[i];
      css +=
        '@font-face{font-family:"Inter Tight";font-style:normal;font-weight:' +
        w +
        ';font-display:swap;src:url("' +
        fontFileUrl('inter-tight-latin-ext-' + w + '.woff2') +
        '") format("woff2");unicode-range:' +
        FONT_LATIN_EXT +
        '}';
      css +=
        '@font-face{font-family:"Inter Tight";font-style:normal;font-weight:' +
        w +
        ';font-display:swap;src:url("' +
        fontFileUrl('inter-tight-latin-' + w + '.woff2') +
        '") format("woff2");unicode-range:' +
        FONT_LATIN +
        '}';
    }
    return css;
  }

  function ensureDocumentFonts(doc) {
    if (!doc || !doc.head || doc.getElementById('bt-inter-tight')) return;
    var style = doc.createElement('style');
    style.id = 'bt-inter-tight';
    style.textContent = fontFaceCss();
    doc.head.appendChild(style);
  }

  function countsLookPainted(el, text) {
    if (el.__btCountText !== text) return false;
    if (!/\d/.test(text)) return true;
    return !!el.querySelector('b.stat');
  }

  function paintCounts(el) {
    if (!el) return;
    var text = el.textContent;
    if (countsLookPainted(el, text)) return;
    el.__btCountText = text;
    var html = escapeHtml(text).replace(/(%?\d[\d.,]*)/g, '<b class="stat">$1</b>');
    if (el.innerHTML !== html) el.innerHTML = html;
  }

  function panelCss() {
    return (
      fontFaceCss() +
      ':host{color-scheme:light;--font:\"Inter Tight\",Inter,\"Segoe UI\",sans-serif;' +
      '--paper:#ffffff;--card:#ffffff;--sand:#f3f8fc;--ink:#1d2226;--muted:#3d4c5c;--line:#d6e0e8;' +
      '--focus:#0a66c2;--accent:#0a66c2;--accent-pressed:#004182;--accent-disabled:#8eb4d8;--on-accent:#fff;' +
      '--accent-text:#0a66c2;--ok:#1f6b3a;--danger:#9f2b2b;--danger-soft:#fdecec;' +
      'position:fixed;top:52px;right:0;bottom:0;z-index:1000;width:336px;max-width:100vw;' +
      'display:flex;flex-direction:column;overflow:hidden;margin:0 !important;padding:0 !important;' +
      'box-sizing:border-box !important;min-width:0 !important;white-space:normal !important;' +
      'background:var(--card);color:var(--ink);border:0;border-left:1px solid var(--line);border-radius:0;' +
      'box-shadow:-6px 0 20px rgba(16,42,67,.10);font:400 13px/1.45 var(--font);}' +
      ':host(.bsp-collapsed){display:none !important}' +
      ':host(.bsp-min){height:auto;border-bottom:1px solid var(--line);border-bottom-left-radius:12px}' +
      '*,*::before,*::after{box-sizing:border-box;min-width:0;max-width:100%}' +
      '.bsp-root{display:flex;flex-direction:column;min-width:0;min-height:0;max-width:100%;flex:1 1 auto;overflow:hidden;white-space:normal;overflow-wrap:anywhere}' +
      ':host(.bsp-min) .bsp-body{display:none}' +
      ':host(.bsp-min) .bsp-mini{display:flex}' +
      '.bsp-mini{display:none;flex-direction:column;gap:2px;padding:4px 16px 6px;min-width:0;max-width:100%}' +
      '.bsp-mini-top{display:flex;align-items:center;gap:8px;min-width:0;min-height:32px}' +
      '.bsp-mini-status{font:500 12px/1.2 var(--font);color:var(--ink);overflow-wrap:anywhere;min-width:0;max-width:100%}' +
      '.bsp-body{display:flex;flex-direction:column;gap:12px;padding:16px;min-width:0;min-height:0;max-width:100%;flex:1 1 auto;overflow:hidden}' +
      '.bsp-head,.bsp-field,.bsp-actions,.bsp-hero,.bsp-credit{min-width:0;max-width:100%}' +
      '.bsp-head{user-select:none;-webkit-user-select:none;display:flex;align-items:center;gap:2px;margin:0}' +
      '.bsp-title{font:600 16px/1.25 var(--font);letter-spacing:-.02em;flex:1 1 auto;min-width:0;overflow-wrap:anywhere}' +
      '.bsp-head .bsp-title{flex:1 1 auto;min-width:0;overflow-wrap:normal;word-break:normal}' +
      '.bsp-phase{flex:0 1 auto;max-width:46%;font:600 12px/1.2 var(--font);padding:4px 8px;border-radius:999px;border:1px solid var(--line);color:var(--ink);background:var(--sand);overflow-wrap:anywhere}' +
      '.bsp-head .bsp-phase{flex-shrink:0;max-width:none;white-space:nowrap;overflow-wrap:normal;word-break:normal}' +
      '.bsp-head .bsp-icon{width:26px;height:26px}' +
      '.bsp-root[data-phase="scanning"] .bsp-phase{border-color:var(--accent-text);color:var(--accent-text)}' +
      '.bsp-root[data-phase="done"] .bsp-phase{border-color:var(--ok);color:var(--ok)}' +
      '.bsp-root[data-phase="stopped"] .bsp-phase{border-color:var(--muted);color:var(--ink)}' +
      '.bsp-root[data-phase="error"] .bsp-phase{border-color:var(--danger);color:var(--danger);background:var(--danger-soft)}' +
      '.bsp-icon{flex:none;width:32px;height:32px;padding:0;border-radius:8px;border:1px solid transparent;background:transparent;' +
      'color:var(--ink);cursor:pointer;display:inline-flex;align-items:center;justify-content:center;font:600 18px/1 var(--font);overflow:hidden}' +
      '.bsp-icon:hover{background:var(--sand)}' +
      '.bsp-field{display:flex;flex-direction:column;gap:4px}' +
      '.bsp-hero{flex:1 1 auto;display:flex;flex-direction:column;gap:12px;padding-top:12px;overflow-y:auto}' +
      '.bsp-pct{font:600 48px/1 var(--font);letter-spacing:-.03em;font-variant-numeric:tabular-nums;color:var(--accent)}' +
      '.bsp-joke{margin-top:12px;font:500 17px/1.45 var(--font);letter-spacing:-.01em;color:var(--ink);text-wrap:pretty}' +
      '.bsp-joke span{display:block;animation:bsp-joke .5s ease both}' +
      '.bsp-fest{flex:none;margin-top:auto;border-radius:12px;overflow:hidden;border:1px solid var(--line)}' +
      '.bsp-fest svg{display:block;width:100%;height:auto;background:linear-gradient(#00264a,#0a5cb0)}.bsp-fest p{margin:0;padding:4px 12px 12px;text-align:center;font:600 13px/1.4 var(--font);color:var(--ink)}' +
      '@media (max-height:680px){.bsp-fest{display:none}}' +
      '@keyframes bsp-joke{from{opacity:0;transform:translateY(8px)}}' +
      '.bsp-root:not([data-phase="scanning"]) .bsp-joke,.bsp-root:not([data-phase="scanning"]):not([data-phase="done"]) .bsp-pct,' +
      '.bsp-root[data-phase="idle"] .bsp-hero .bsp-bar{display:none}' +
      '.bsp-range-label{display:block;margin:0;font:500 12px/1.45 var(--font);color:var(--muted);overflow-wrap:anywhere}' +
      '.bsp-range{display:block;width:100%;max-width:100%;min-width:0;margin:0;padding:8px 10px;border:1px solid var(--line);border-radius:10px;background:var(--card);font:500 13px/1.2 var(--font);color:var(--ink)}' +
      '.bsp-status{margin:0;font:500 13.5px/1.45 var(--font);color:var(--ink);overflow-wrap:anywhere;white-space:normal;min-width:0;max-width:100%}' +
      '.bsp-root[data-phase="error"] .bsp-status{color:var(--danger)}' +
      '.bsp-bar{flex:none;height:12px;width:100%;border-radius:999px;background:var(--sand);border:1px solid var(--line);overflow:hidden;margin:0;max-width:100%}' +
      '.bsp-bar-mini{height:4px}' +
      '.bsp-bar-fill{height:100%;width:0%;max-width:100%;background:var(--accent);transition:width .35s ease}' +
      '.bsp-bar.is-indeterminate .bsp-bar-fill{width:100%;opacity:.9;background:repeating-linear-gradient(90deg,var(--accent) 0 12px,transparent 12px 20px);animation:bsp-indet 1s linear infinite}' +
      '@keyframes bsp-indet{to{transform:translateX(20px)}}' +
      '.bsp-keepopen{margin:0;font:400 12px/1.4 var(--font);color:var(--ink);background:var(--sand);border:1px solid var(--line);border-radius:8px;padding:7px 10px;overflow-wrap:anywhere}' +
      '.bsp-keepopen[hidden],.bsp-results[hidden],.bsp-stop[hidden]{display:none !important}' +
      '.bsp-actions{display:flex;flex-direction:column;gap:8px;flex:none}' +
      '.bsp-stop{font:600 13px/1 var(--font);padding:11px 18px;border:1px solid var(--danger);border-radius:10px;background:var(--danger-soft);color:var(--danger);cursor:pointer;width:100%;max-width:100%;min-width:0}' +
      '.bsp-stop:hover{background:var(--danger);color:var(--on-accent)}' +
      '.bsp-stop:disabled{opacity:.7;cursor:progress}' +
      '.bsp-mini .bsp-stop{margin-top:4px;padding:8px 12px}' +
      '.bsp-results,.bsp-start{font:600 13px/1 var(--font);padding:11px 18px;border:0;border-radius:10px;color:var(--on-accent);cursor:pointer;width:100%;max-width:100%;min-width:0}' +
      '.bsp-results{background:var(--accent)}' +
      '.bsp-results:hover{background:var(--accent-pressed)}' +
      'b.stat{font-weight:700;font-variant-numeric:tabular-nums}' +
      '.bsp-start{background:var(--accent)}' +
      '.bsp-start:hover{background:var(--accent-pressed)}' +
      '.bsp-start:disabled{background:var(--accent-disabled);color:var(--on-accent);cursor:progress;box-shadow:none}' +
      '.bsp-credit{text-align:start;margin:0;padding-top:12px;border-top:1px solid var(--line);font-size:12px;line-height:1.45;overflow-wrap:anywhere}' +
      '.bsp-credit .credit-name,.bsp-credit .credit-links{font:500 12px/1.45 var(--font);color:var(--muted);overflow-wrap:anywhere;white-space:normal;max-width:100%}' +
      '.bsp-credit a{color:var(--accent-text);text-decoration:underline;text-underline-offset:2px;white-space:normal;overflow-wrap:anywhere;word-break:break-word;max-width:100%}' +
      '.bsp-credit .credit-sep{margin:0 5px;color:var(--muted)}' +
      'button:focus-visible,select:focus-visible,a:focus-visible{outline:2px solid var(--focus);outline-offset:2px}' +
      '@media (prefers-reduced-motion:reduce){:host,.bsp-body,.bsp-mini,.bsp-bar-fill{transition:none !important}' +
      '.bsp-bar.is-indeterminate .bsp-bar-fill{animation:none}.bsp-joke span{animation:none}}'
    );
  }

  var api = {
    shouldShowGoToResults: shouldShowGoToResults,
    escapeHtml: escapeHtml,
    humanEndReason: humanEndReason,
    shouldCollapseOnMount: shouldCollapseOnMount,
    phaseLabel: phaseLabel,
    readHostTheme: readHostTheme,
    watchHostTheme: watchHostTheme,
    panelInnerHtml: panelInnerHtml,
    panelCss: panelCss,
    formatPanelStatus: formatPanelStatus,
    formatMiniStatus: formatMiniStatus,
    rememberScanMode: rememberScanMode,
    externalLinkRel: externalLinkRel,
    parseKnownTotal: parseKnownTotal,
    formatRunningLabel: formatRunningLabel,
    setJokes: setJokes,
    JOKES: JOKES,
    layoutPanel: layoutPanel,
    installPanel: installPanel,
  };

  root.BasvuruScrapePanelUi = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this);

  /* export-html.js */
/**
 * Pure HTML report builder for offline export.
 * Browser: global BasvuruExportHtml. Node: module.exports.
 * Markup mirrors extension/results.html (offline title, empty state, footer).
 * Job links and logos are filtered here, before anything is written into the file.
 */
(function (root) {
  'use strict';

  if (typeof module !== 'undefined' && module.exports && !root.BasvuruUrlAllow) {
    require('./url-allow.js');
  }

  function escapeJsonForScript(snapshot) {
    return JSON.stringify(snapshot == null ? null : snapshot).replace(/</g, '\\u003c');
  }

  function todayYmd(d) {
    var x = d || new Date();
    var y = x.getFullYear();
    var m = String(x.getMonth() + 1).padStart(2, '0');
    var day = String(x.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  function filenameForDate(d) {
    return 'basvuru-raporu-' + todayYmd(d) + '.html';
  }

  var SHELL = "\n<div id=\"boot-empty\" class=\"empty-boot\">\n  <p class=\"empty-title\">Bu raporda başvuru kaydı yok</p>\n  <p>Rapor, tarama sırasında kaydedilen başvuruları gösterir.</p>\n</div>\n<div class=\"wrap panel-hidden\" id=\"app\">\n  <header class=\"hero\">\n    <div class=\"hero-top\">\n      <div>\n        <p class=\"kicker\">LinkedIn başvuru kaydı <span class=\"dot\" aria-hidden=\"true\"></span> <span id=\"kicker-range\">—</span> <span class=\"dot\" aria-hidden=\"true\"></span> <span id=\"kicker-scraped\">—</span></p>\n        <h1><span class=\"hero-num\" id=\"hero-total\">0</span> başvuru yaptın</h1>\n        <p class=\"lede\"><strong id=\"hero-companies\">0</strong> şirkete başvurdun. <strong id=\"hero-viewed\">0</strong> başvurun görüntülendi, <strong id=\"hero-cv\">0</strong> tanesinde CV’n indirildi.</p>\n      </div>\n    </div>\n    <div class=\"hero-stats\">\n      <div class=\"unseen-box\">\n        <div class=\"lbl\">Hiç görüntülenmedi</div>\n        <div class=\"num\" id=\"unseen-box-num\">0</div>\n        <div class=\"sub\" id=\"unseen-box-sub\">/ 0 başvuru</div>\n      </div>\n      <div class=\"seal\">\n        <div class=\"lbl\">Görüntülenme oranı</div>\n        <div class=\"num\" id=\"seal-rate\">%0</div>\n        <div class=\"sub\" id=\"seal-sub\">CV indirilenler dahil</div>\n      </div>\n    </div>\n  </header>\n\n  <aside class=\"note\" aria-labelledby=\"note-title\">\n    <svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M12 11v6M12 7.5v.1M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18z\"/></svg>\n    <div>\n      <h2 id=\"note-title\">Hemen küsme, LinkedIn her şeyi görmüyor</h2>\n      <p>Bu sayılar yalnızca LinkedIn’deki görüntülenmeleri ve CV indirmelerini kapsar. Firmalar 3. parti hizmetler kullanıyor, sana e-postayla dönüyor veya bildirim gitmeden CV’ni indiriyor olabilir.</p>\n    </div>\n  </aside>\n\n  <section class=\"panel\" aria-labelledby=\"ozet-title\">\n    <div class=\"panel-head\">\n      <h2 id=\"ozet-title\">Özet</h2>\n      <p>Başvuru, görüntülenme ve CV indirme sayıları.</p>\n    </div>\n    <div class=\"funnel\">\n      <article class=\"step\">\n        <div class=\"k\">Toplam başvuru</div>\n        <div class=\"n\" id=\"fn-total\">0</div>\n        <div class=\"track\"><div class=\"fill\" data-bar=\"total\"></div></div>\n        <div class=\"s\">tamamı</div>\n      </article>\n      <article class=\"step viewed\">\n        <div class=\"k\">Görüntülenen başvuru</div>\n        <div class=\"n\" id=\"fn-viewed\">0</div>\n        <div class=\"track\"><div class=\"fill\" data-bar=\"viewed\"></div></div>\n        <div class=\"s\" id=\"fn-viewed-p\">%0</div>\n        <p class=\"step-note\">CV indirilenler dahil</p>\n      </article>\n      <article class=\"step cv\">\n        <div class=\"k\">CV indirilen</div>\n        <div class=\"n\" id=\"fn-cv\">0</div>\n        <div class=\"track\"><div class=\"fill\" data-bar=\"cv\"></div></div>\n        <div class=\"s\" id=\"fn-cv-p\">%0</div>\n        <p class=\"step-note\">Görüntülenenlerin içinden</p>\n      </article>\n      <article class=\"step repost\">\n        <div class=\"k\">Bakılmadan yeniden yayın</div>\n        <div class=\"n\" id=\"fn-repost\">0</div>\n        <div class=\"track\"><div class=\"fill\" data-bar=\"repost\"></div></div>\n        <div class=\"s\" id=\"fn-repost-p\">%0</div>\n        <p class=\"step-note\">Görüntülenmeyenlerin içinden</p>\n      </article>\n    </div>\n    <div class=\"mix-block\">\n      <h3 class=\"mix-title\" id=\"mix-title\">Çalışma şekli</h3>\n      <div class=\"mix\" id=\"mix\"></div>\n    </div>\n  </section>\n\n  <section class=\"panel\" aria-labelledby=\"zaman-title\">\n    <div class=\"panel-head\">\n      <h2 id=\"zaman-title\">Ne zaman başvurdun, ne kadarına bakıldı?</h2>\n      <p id=\"zaman-note\"></p>\n    </div>\n    <div id=\"timeline\"></div>\n  </section>\n\n  <section class=\"panel duo\" aria-label=\"Firmaların ilgisi\">\n    <div>\n      <h2>Sana en çok bakanlar</h2>\n      <p class=\"duo-note\">LinkedIn’de en çok başvurunu görüntüleyen firmalar.</p>\n      <div class=\"rank\" id=\"rank-seen\"></div>\n    </div>\n    <div>\n      <h2>Hiç bakmayanlar</h2>\n      <p class=\"duo-note\">En az 2 başvurun olup hiçbiri görüntülenmeyenler.</p>\n      <div class=\"rank\" id=\"rank-silent\"></div>\n    </div>\n  </section>\n\n  <section class=\"panel\" aria-labelledby=\"top-title\">\n    <div class=\"panel-head\">\n      <h2 id=\"top-title\">En çok başvurduğun şirketler</h2>\n      <p>Karta tıklayınca o şirket arşivde açılır.</p>\n    </div>\n    <div class=\"tops\" id=\"tops\"></div>\n  </section>\n\n  <section class=\"panel\" id=\"arsiv\" aria-labelledby=\"arsiv-title\">\n    <div class=\"panel-head\">\n      <h2 id=\"arsiv-title\">Arşiv</h2>\n      <p>Şirket adına göre gruplandı.</p>\n    </div>\n    <div class=\"tabs\" id=\"main-tabs\" role=\"tablist\" aria-label=\"Arşiv görünümleri\">\n      <button class=\"tab active\" id=\"tab-companies\" role=\"tab\" aria-selected=\"true\" aria-controls=\"view-companies\" data-view=\"companies\" type=\"button\" tabindex=\"0\">Şirketler</button>\n      <button class=\"tab\" id=\"tab-viewed\" role=\"tab\" aria-selected=\"false\" aria-controls=\"view-viewed\" data-view=\"viewed\" type=\"button\" tabindex=\"-1\">Görüntülenenler</button>\n      <button class=\"tab\" id=\"tab-cv\" role=\"tab\" aria-selected=\"false\" aria-controls=\"view-cv\" data-view=\"cv\" type=\"button\" tabindex=\"-1\">CV indirilenler</button>\n      <button class=\"tab\" id=\"tab-repost-nv\" role=\"tab\" aria-selected=\"false\" aria-controls=\"view-repost-nv\" data-view=\"repost-nv\" type=\"button\" tabindex=\"-1\">Görüntülenmeden yeniden yayınlananlar</button>\n      <button class=\"tab\" id=\"tab-gallery\" role=\"tab\" aria-selected=\"false\" aria-controls=\"view-gallery\" data-view=\"gallery\" type=\"button\" tabindex=\"-1\">Logo görünümü</button>\n    </div>\n    <div class=\"toolbar\" id=\"toolbar\">\n      <label class=\"visually-hidden\" for=\"q\">Şirket veya pozisyon ara</label>\n      <input type=\"search\" id=\"q\" placeholder=\"Şirket veya pozisyon ara…\" autocomplete=\"off\" aria-label=\"Şirket veya pozisyon ara\" />\n      <select id=\"sort\" aria-label=\"Sıralama\">\n        <option value=\"count-desc\">Başvuru sayısı</option>\n        <option value=\"newest\">En yeni önce</option>\n        <option value=\"oldest\">En eski önce</option>\n        <option value=\"name-asc\">Şirket A→Z</option>\n        <option value=\"viewed-first\">Önce görüntülenenler</option>\n      </select>\n      <div class=\"chip-filters\">\n        <button type=\"button\" class=\"chip\" data-filter=\"viewed\" aria-pressed=\"false\">Görüntülendi</button>\n        <button type=\"button\" class=\"chip\" data-filter=\"cv\" aria-pressed=\"false\">CV indirildi</button>\n        <button type=\"button\" class=\"chip\" data-filter=\"repost\" aria-pressed=\"false\">Yeniden yayınlanan</button>\n        <button type=\"button\" class=\"chip\" data-filter=\"repost-nv\" aria-pressed=\"false\">Görüntülenmeden yeniden yayınlandı</button>\n      </div>\n      <div class=\"meta-line\" id=\"result-meta\" aria-live=\"polite\">—</div>\n      <div class=\"toolbar-actions\">\n        <button type=\"button\" class=\"btn-json\" id=\"btn-json\">JSON indir</button>\n        <button type=\"button\" class=\"btn-json\" id=\"btn-html\">HTML indir</button>\n        <button type=\"button\" class=\"btn-json\" id=\"btn-pdf\">Özeti PDF olarak indir</button>\n      </div>\n    </div>\n    <div id=\"view-companies\" class=\"company-list\" role=\"tabpanel\" aria-labelledby=\"tab-companies\"></div>\n    <div id=\"view-viewed\" class=\"highlight-list panel-hidden\" role=\"tabpanel\" aria-labelledby=\"tab-viewed\"></div>\n    <div id=\"view-cv\" class=\"highlight-list panel-hidden\" role=\"tabpanel\" aria-labelledby=\"tab-cv\"></div>\n    <div id=\"view-repost-nv\" class=\"highlight-list panel-hidden\" role=\"tabpanel\" aria-labelledby=\"tab-repost-nv\"></div>\n    <div id=\"view-gallery\" class=\"gallery panel-hidden\" role=\"tabpanel\" aria-labelledby=\"tab-gallery\"></div>\n  </section>\n\n  <footer class=\"colophon\">\n    <div>Tarama tarihi: <span id=\"ft-scraped\">—</span></div>\n    <div><span id=\"ft-count\">0</span> başvuru · çevrimdışı rapor</div>\n    <div class=\"credit-block\">\n      <div class=\"credit-name\">Geliştiren: Bora Ata Türkoğlu</div>\n      <div class=\"credit-links\">\n        __CREDIT_LINKS__\n      </div>\n    </div>\n  </footer>\n</div>\n<div id=\"print-root\" class=\"print-root\" hidden></div>\n";

  function blankAnchorHtml(href, label) {
    return '<a href="' + href + '" target="_blank" rel="noopener noreferrer">' + label + '</a>';
  }

  function creditLinksHtml() {
    return (
      blankAnchorHtml('https://boraturkoglu.com', 'boraturkoglu.com') +
      '\n        <span class="credit-sep">·</span>\n        ' +
      blankAnchorHtml('https://www.linkedin.com/in/boracomet/', 'LinkedIn') +
      '\n        <span class="credit-sep">·</span>\n        ' +
      blankAnchorHtml('https://github.com/boracomet', 'GitHub')
    );
  }

  SHELL = SHELL.replace('__CREDIT_LINKS__', creditLinksHtml());

  function allowApi() {
    return root.BasvuruUrlAllow || null;
  }

  function safeJobUrl(url) {
    var A = allowApi();
    var raw = typeof url === 'string' ? url.trim() : '';
    if (!raw || !A) return '';
    if (typeof A.safeJobUrl === 'function') {
      var out = A.safeJobUrl(raw);
      return typeof out === 'string' ? out.trim() : '';
    }
    if (typeof A.isAllowedJobUrl === 'function' && A.isAllowedJobUrl(raw)) return raw;
    return '';
  }

  function safeLogoUrl(url) {
    var A = allowApi();
    var raw = typeof url === 'string' ? url.trim() : '';
    if (!raw || !A) return '';
    if (typeof A.safeLogoUrl === 'function') {
      var out = A.safeLogoUrl(raw);
      return typeof out === 'string' ? out.trim() : '';
    }
    if (typeof A.isAllowedLogoUrl === 'function' && A.isAllowedLogoUrl(raw)) return raw;
    return '';
  }

  var JOB_URL_KEYS = { jobUrl: true };
  var LOGO_URL_KEYS = { companyLogoUrl: true };

  function scrubSnapshot(value, key) {
    if (Array.isArray(value)) {
      return value.map(function (item) {
        return scrubSnapshot(item, '');
      });
    }
    if (value && typeof value === 'object') {
      var out = {};
      for (var k in value) {
        if (!Object.prototype.hasOwnProperty.call(value, k)) continue;
        var next = scrubSnapshot(value[k], k);
        if (typeof next === 'undefined') continue;
        out[k] = next;
      }
      return out;
    }
    if (typeof value !== 'string') return value;
    if (JOB_URL_KEYS[key]) return safeJobUrl(value) || undefined;
    if (LOGO_URL_KEYS[key]) return safeLogoUrl(value) || undefined;
    return value;
  }

  // The saved report renders titles and logos itself. It must not ship the allowlist.
  function reportResultsJs(src) {
    var s = String(src || '');
    var from = s.indexOf('function allowedJobHref(');
    var to = s.indexOf('function logoEl(');
    if (from < 0 || to < from) return s;
    return (
      s.slice(0, from) +
      'function allowedJobHref(url) {\n' +
      "  return String(url || '').trim();\n" +
      '}\n' +
      'function allowedLogoSrc(url) {\n' +
      "  return String(url || '').trim();\n" +
      '}\n' +
      s.slice(to)
    );
  }

  function scriptBody(src) {
    return String(src || '').replace(/<\/(script)/gi, '<\\/$1');
  }

  function buildStandaloneHtml(opts) {
    opts = opts || {};
    var snapshot = scrubSnapshot(opts.snapshot || { applications: [] });
    var css = String(opts.css || '');
    var statusJs = String(opts.statusJs || '');
    var resultsJs = reportResultsJs(opts.resultsJs || '');
    var dataJson = escapeJsonForScript(snapshot);
    var assetsJson = escapeJsonForScript({
      css: css,
      statusJs: statusJs,
      resultsJs: resultsJs,
    });

    return (
      '<!DOCTYPE html>\n' +
      '<html lang="tr">\n' +
      '<head>\n' +
      '<meta charset="UTF-8" />\n' +
      '<meta name="viewport" content="width=device-width, initial-scale=1" />\n' +
      '<meta name="color-scheme" content="light" />\n' +
      '<title>Başvuru İstatistikleri (çevrimdışı rapor)</title>\n' +
      '<style>\n' +
      css +
      '\n</style>\n' +
      '</head>\n' +
      '<body data-embedded="1">\n' +
      SHELL +
      '<script>\n' +
      'window.__BASVURU_SNAPSHOT__ = ' +
      dataJson +
      ';\n' +
      'window.__BASVURU_ASSETS__ = ' +
      assetsJson +
      ';\n' +
      '</script>\n' +
      '<script>\n' +
      scriptBody(statusJs) +
      '\n</script>\n' +
      '<script>\n' +
      scriptBody(resultsJs) +
      '\n</script>\n' +
      '</body>\n' +
      '</html>\n'
    );
  }

  var api = {
    buildStandaloneHtml: buildStandaloneHtml,
    escapeJsonForScript: escapeJsonForScript,
    filenameForDate: filenameForDate,
    todayYmd: todayYmd,
  };

  root.BasvuruExportHtml = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this);

  globalThis.BasvuruResultsView = {
    open: function () {
      var snap = store.basvuruSnapshot;
      if (!snap) return;
      var E = globalThis.BasvuruExportHtml;
      var html = E.buildStandaloneHtml({ snapshot: snap, css: "/* Shared design tokens for the popup and the results page.\n   The LinkedIn scan panel mirrors these values in scrape-panel-ui.js\n   (it cannot link this file without a manifest change).\n   Inter Tight (OFL-1.1) is stored in fonts/. Latin-ext covers Turkish. */\n\n:root {\n  color-scheme: light;\n\n  --font-sans: \"Inter Tight\", Inter, \"Segoe UI\", sans-serif;\n  --font-serif: \"Inter Tight\", Inter, \"Segoe UI\", sans-serif;\n\n  --text-xs: 0.75rem;\n  --text-sm: 0.8125rem;\n  --text-md: 0.875rem;\n  --text-lg: 1rem;\n  --text-xl: 1.35rem;\n  --text-2xl: 2rem;\n\n  --space-1: 4px;\n  --space-2: 8px;\n  --space-3: 12px;\n  --space-4: 16px;\n  --space-5: 24px;\n  --space-6: 32px;\n  --space-7: 40px;\n\n  --radius-sm: 8px;\n  --radius-md: 12px;\n  --radius-lg: 16px;\n  --radius-xl: 22px;\n  --radius-pill: 999px;\n\n  --paper: #f7f9fb;\n  --paper-2: #e8f3ff;\n  --card: #ffffff;\n  --sand: #f3f8fc;\n  --ink: #1d2226;\n  --muted: #3d4c5c;\n  --faint: #52606d;\n  --line: #d6e0e8;\n  --line-strong: #b7c6d4;\n  --fill: #0a66c2;\n  --on-fill: #ffffff;\n  --focus: #0a66c2;\n  --accent: #0a66c2;\n  --accent-pressed: #004182;\n  --accent-disabled: #8eb4d8;\n  --accent-text: #0a66c2;\n  --on-accent: #ffffff;\n  --teal: #0a66c2;\n  --teal-soft: #e8f3ff;\n  --blue: #004182;\n  --blue-soft: #e8f3ff;\n  --gold: #1d4e89;\n  --gold-soft: #e8f3ff;\n  --rust: #9f2b2b;\n  --rose: #9f1239;\n  --rose-soft: #fde8ee;\n  --repost: #8f2429;\n  --repost-soft: #fde4e4;\n  --yes: #4c1d95;\n  --yes-soft: #efe7ff;\n  --closed: #3d4c5c;\n  --closed-soft: #eef3f7;\n  --hero: #004182;\n  --hero-2: #0a66c2;\n  --hero-text: #ffffff;\n  --hero-muted: #d7e7f7;\n  --hero-em: #ffffff;\n  --mix-remote: #0a66c2;\n  --mix-hybrid: #378fe9;\n  --mix-onsite: #004182;\n  --mix-gap: #e8f3ff;\n  --ok: #1f6b3a;\n  --ok-soft: #e7f6ec;\n  --warn: #7a5b00;\n  --warn-soft: #fff6d8;\n  --danger: #9f2b2b;\n  --danger-soft: #fdecec;\n  --shadow: 0 1px 0 rgba(29, 34, 38, 0.04), 0 16px 40px rgba(16, 42, 67, 0.06);\n  --shadow-pop: 0 12px 32px rgba(16, 42, 67, 0.12);\n}\n\n\n\n* { box-sizing: border-box; }\nhtml { scroll-behavior: smooth; }\nhtml, body { margin: 0; padding: 0; }\nbody {\n  min-height: 100vh;\n  color: var(--ink);\n  font-family: var(--font-sans);\n  font-size: var(--text-lg);\n  font-weight: 400;\n  line-height: 1.45;\n  background: var(--paper);\n  letter-spacing: -0.011em;\n}\na { color: inherit; }\nbutton, input, select { font-family: inherit; color: inherit; }\n::selection { background: #d6e8fa; color: var(--ink); }\n.stat {\n  font-weight: 700;\n  font-variant-numeric: tabular-nums;\n}\n\n.visually-hidden {\n  position: absolute;\n  width: 1px;\n  height: 1px;\n  padding: 0;\n  margin: -1px;\n  overflow: hidden;\n  clip: rect(0, 0, 0, 0);\n  white-space: nowrap;\n  border: 0;\n}\n\n.wrap {\n  max-width: 1120px;\n  margin: 0 auto;\n  padding: var(--space-6) var(--space-5) var(--space-7);\n}\n\n.embed { overscroll-behavior: contain; }\n.embed .wrap { padding-top: var(--space-5); }\n\n.hero {\n  position: relative;\n  overflow: hidden;\n  background:\n    radial-gradient(620px 280px at 100% 0%, rgba(120, 186, 255, 0.42), transparent 58%),\n    linear-gradient(105deg, #00315c 0%, #004182 42%, #0a66c2 100%);\n  color: var(--hero-text);\n  border: 1px solid transparent;\n  border-radius: var(--radius-xl);\n  padding: var(--space-6) var(--space-7) var(--space-5);\n  box-shadow: var(--shadow-pop);\n}\n.hero-top { display: flex; align-items: center; justify-content: space-between; gap: var(--space-5); }\n.hero-top > :first-child { flex: 1 1 auto; min-width: 0; }\n.hero-art { flex: 0 1 340px; min-width: 220px; margin: calc(-1 * var(--space-4)) 0 0; }\n.hero-art svg { display: block; width: 100%; height: auto; border-radius: 0 0 var(--radius-lg) var(--radius-lg); }\n.hero-stats { display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-3); margin-top: var(--space-5); }\n\n.note {\n  display: flex;\n  gap: var(--space-3);\n  margin-top: var(--space-4);\n  padding: var(--space-4) var(--space-5);\n  border: 1px solid #f0c36d;\n  border-radius: var(--radius-lg);\n  background: #fff8ea;\n}\n.note svg { flex: none; width: 24px; height: 24px; fill: none; stroke: #8a5a00; stroke-width: 2; stroke-linecap: round; }\n.note h2 { margin: 0; font-size: var(--text-lg); font-weight: 600; line-height: 24px; letter-spacing: -0.02em; }\n.note p { margin: 4px 0 0; max-width: 72ch; font-size: var(--text-md); line-height: 1.5; color: var(--muted); }\n\n.festive-panel { display: grid; grid-template-columns: 280px minmax(0, 1fr); gap: var(--space-6); align-items: center; }\n.festive-panel[hidden], .hero-art[hidden] { display: none; }\n.festive-tree svg { display: block; width: 100%; height: auto; }\n.festive-panel h2, .duo h2 { margin: 0; font-size: 1.15rem; font-weight: 600; letter-spacing: -0.02em; }\n.festive-lede, .duo-note { margin: 4px 0 0; color: var(--muted); font-size: var(--text-md); }\n.festive-list { margin: var(--space-4) 0 0; }\n.festive-list > div { display: grid; grid-template-columns: 160px minmax(0, 1fr); gap: var(--space-3); align-items: baseline; padding: 10px 0; border-top: 1px solid var(--line); }\n.festive-list dd { display: flex; gap: var(--space-3); align-items: baseline; margin: 0; font-size: var(--text-md); }\n.festive-list dd strong { flex: none; min-width: 2.2em; font-size: 1.15rem; font-variant-numeric: tabular-nums; }\n.festive-wish { margin: var(--space-3) 0 0; font-weight: 600; color: #17663a; }\n.tag { display: inline-block; padding: 4px 12px; border-radius: var(--radius-pill); font-size: var(--text-sm); font-weight: 600; white-space: nowrap; }\n.tag.seen { background: #e8f3ff; color: #004182; }\n.tag.cv { background: #e7f6ec; color: #17663a; }\n.tag.wait { background: #fff4e0; color: #7a4b00; }\n.tag.again { background: #fdecec; color: #9f2b2b; }\n\n.tl-legend { display: flex; gap: var(--space-4); margin-bottom: var(--space-3); font-size: var(--text-sm); }\n.sw.seen, .tl-bar .seen { background: #0a66c2; }\n.sw.unseen, .tl-bar .unseen { background: #a9bccd; }\n.tl { display: grid; grid-template-columns: repeat(var(--n), minmax(0, 1fr)); gap: 6px; }\n.tl-col { position: relative; border-radius: var(--radius-sm); }\n.tl-col:hover { background: var(--sand); }\n.tl-plot { display: flex; align-items: flex-end; justify-content: center; height: 180px; padding-top: 22px; border-bottom: 1px solid var(--line-strong); }\n.tl-bar { position: relative; display: flex; flex-direction: column; gap: 2px; width: min(36px, 76%); }\n.tl-bar b { position: absolute; bottom: 100%; left: 50%; transform: translateX(-50%); font-size: var(--text-xs); font-variant-numeric: tabular-nums; }\n.tl-bar i { display: block; min-height: 2px; }\n.tl-bar i:first-of-type { border-radius: 4px 4px 0 0; }\n.tl-x { display: block; padding: 6px 0 4px; text-align: center; font-size: var(--text-xs); color: var(--muted); white-space: nowrap; }\n.tl-tip {\n  position: absolute; z-index: 3; bottom: calc(100% - 20px); left: 50%; transform: translateX(-50%); display: none; pointer-events: none;\n  padding: 8px 12px; border-radius: var(--radius-sm); background: var(--ink); color: #fff; font-size: var(--text-xs); line-height: 1.5; white-space: nowrap;\n}\n.tl-tip strong { display: block; }\n.tl-col:hover .tl-tip, .tl-col:focus-visible .tl-tip { display: block; }\n.tl-col:first-child .tl-tip { left: 0; transform: none; }\n.tl-col:last-child .tl-tip { left: auto; right: 0; transform: none; }\n.tl-table { margin-top: var(--space-3); font-size: var(--text-sm); }\n.tl-table summary { cursor: pointer; color: var(--accent-text); font-weight: 600; }\n.tl-table table { width: 100%; margin-top: var(--space-2); border-collapse: collapse; font-variant-numeric: tabular-nums; }\n.tl-table th, .tl-table td { padding: 6px 8px; border-bottom: 1px solid var(--line); text-align: right; }\n.tl-table th:first-child, .tl-table td:first-child { text-align: left; }\n\n.duo { display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-6); }\n.duo > div { min-width: 0; }\n.rank { margin-top: var(--space-3); }\n.rank-row { display: flex; align-items: center; gap: var(--space-3); width: 100%; padding: 8px; border: 0; border-top: 1px solid var(--line); background: transparent; text-align: left; cursor: pointer; }\n.rank-row:hover { background: var(--sand); }\n.rank-row .logo, .rank-row .logo.ph { width: 32px; height: 32px; border-radius: var(--radius-sm); }\n.rank-row .nm { flex: 1 1 auto; min-width: 0; font-weight: 600; font-size: var(--text-md); }\n.rank-row .ct { flex: none; color: var(--muted); font-size: var(--text-sm); }\n\n.kicker {\n  display: flex;\n  flex-wrap: wrap;\n  gap: var(--space-2);\n  align-items: center;\n  margin: 0 0 var(--space-4);\n  color: var(--hero-muted);\n  font-size: var(--text-xs);\n  font-weight: 600;\n  letter-spacing: 0.04em;\n  text-transform: uppercase;\n}\n.kicker .dot {\n  width: 4px;\n  height: 4px;\n  border-radius: 50%;\n  background: var(--hero-em);\n  display: inline-block;\n}\n.hero h1 {\n  margin: 0;\n  font-family: var(--font-sans);\n  font-weight: 600;\n  font-size: clamp(1.7rem, 3.4vw, 2.35rem);\n  line-height: 1.2;\n  letter-spacing: -0.02em;\n}\n.hero-num {\n  font-weight: 700;\n  font-variant-numeric: tabular-nums;\n  font-size: 1.35em;\n}\n.lede {\n  margin: var(--space-4) 0 0;\n  max-width: 40rem;\n  color: var(--hero-muted);\n  font-size: var(--text-lg);\n  font-weight: 400;\n  line-height: 1.55;\n}\n.lede strong { color: var(--hero-text); font-weight: 700; font-variant-numeric: tabular-nums; }\n\n.unseen-box, .seal {\n  display: grid;\n  grid-template-columns: auto minmax(0, 1fr);\n  column-gap: var(--space-4);\n  align-items: center;\n  padding: var(--space-4) var(--space-5);\n  border: 1px solid transparent;\n  border-radius: var(--radius-lg);\n}\n.unseen-box { background: var(--card); color: var(--ink); }\n.seal { background: rgba(255, 255, 255, 0.1); border-color: rgba(255, 255, 255, 0.35); }\n.unseen-box .num, .seal .num {\n  grid-row: 1 / 3;\n  font-weight: 700;\n  font-variant-numeric: tabular-nums;\n  font-size: clamp(2.4rem, 5vw, 3.4rem);\n  line-height: 1;\n  letter-spacing: -0.03em;\n}\n.unseen-box .lbl, .seal .lbl { grid-column: 2; align-self: end; font-size: var(--text-md); font-weight: 600; }\n.unseen-box .sub, .seal .sub { grid-column: 2; align-self: start; font-size: var(--text-sm); color: var(--faint); }\n.seal .sub { color: var(--hero-muted); }\n\n.panel {\n  background: var(--card);\n  border: 1px solid var(--line);\n  border-radius: var(--radius-xl);\n  box-shadow: var(--shadow);\n  padding: var(--space-5);\n  margin-top: var(--space-4);\n}\n.panel-head {\n  display: flex;\n  justify-content: space-between;\n  gap: var(--space-3);\n  align-items: baseline;\n  margin-bottom: var(--space-4);\n}\n.panel-head h2 {\n  margin: 0;\n  font-size: 1.15rem;\n  font-weight: 600;\n  letter-spacing: -0.02em;\n}\n.panel-head p { margin: 0; color: var(--muted); font-size: var(--text-md); }\n.panel-head.arsiv-head { align-items: center; }\n.arsiv-heading { display: flex; flex-direction: column; gap: 2px; min-width: 0; }\n.export-menu { position: relative; flex-shrink: 0; }\n.export-menu > summary {\n  list-style: none;\n  cursor: pointer;\n  background: transparent;\n  border: 1px solid var(--line);\n  color: var(--muted);\n  border-radius: var(--radius-md);\n  padding: 6px 10px;\n  font-size: var(--text-sm);\n  font-weight: 600;\n}\n.export-menu > summary::-webkit-details-marker { display: none; }\n.export-menu > summary::marker { content: \"\"; }\n.export-menu[open] > summary {\n  border-color: var(--line-strong);\n  color: var(--ink);\n}\n.export-menu-panel {\n  position: absolute;\n  z-index: 4;\n  right: 0;\n  top: calc(100% + 6px);\n  display: flex;\n  flex-direction: column;\n  min-width: 15rem;\n  padding: 4px;\n  background: var(--card);\n  border: 1px solid var(--line);\n  border-radius: var(--radius-md);\n  box-shadow: var(--shadow-pop);\n}\n.export-menu-panel .btn-json {\n  background: transparent;\n  border-color: transparent;\n  text-align: left;\n  border-radius: var(--radius-sm);\n}\n.export-menu-panel .btn-json:hover {\n  background: var(--sand);\n  border-color: transparent;\n}\n\n.funnel {\n  display: grid;\n  grid-template-columns: repeat(4, minmax(0, 1fr));\n  gap: var(--space-3);\n}\n.step {\n  background: var(--sand);\n  border: 1px solid var(--line);\n  border-radius: var(--radius-lg);\n  padding: var(--space-4);\n  min-width: 0;\n}\n.step .k {\n  color: var(--muted);\n  font-size: var(--text-xs);\n  letter-spacing: 0.04em;\n  text-transform: uppercase;\n  font-weight: 600;\n}\n.step .n {\n  margin-top: var(--space-2);\n  font-weight: 700;\n  font-variant-numeric: tabular-nums;\n  font-size: var(--text-2xl);\n  line-height: 1;\n  color: var(--ink);\n}\n.step .track {\n  margin-top: var(--space-3);\n  height: 8px;\n  border-radius: var(--radius-pill);\n  background: var(--paper);\n  border: 1px solid var(--line);\n  overflow: hidden;\n}\n.step .fill {\n  height: 100%;\n  width: 0;\n  border-radius: inherit;\n  background: var(--blue);\n  transition: width 0.8s cubic-bezier(0.2, 0.7, 0.2, 1);\n}\n.step.viewed .fill { background: var(--mix-remote); }\n.step.cv .fill { background: var(--mix-hybrid); }\n.step.repost .fill { background: var(--repost); }\n.step .s { margin-top: var(--space-2); color: var(--ink); font-size: var(--text-sm); font-weight: 500; }\n#fn-viewed-p,\n#fn-cv-p,\n#fn-repost-p,\n#ft-count {\n  font-weight: 700;\n  font-variant-numeric: tabular-nums;\n}\n.step-note { margin: 4px 0 0; color: var(--muted); font-size: var(--text-xs); }\n\n.mix-block { margin-top: var(--space-5); }\n.mix-title {\n  margin: 0 0 var(--space-3);\n  font-size: var(--text-xs);\n  letter-spacing: 0.04em;\n  text-transform: uppercase;\n  color: var(--muted);\n  font-weight: 600;\n}\n.mix-bar {\n  display: flex;\n  height: 14px;\n  border-radius: var(--radius-pill);\n  overflow: hidden;\n  gap: 2px;\n  background: var(--mix-gap);\n  border: 1px solid var(--line);\n}\n.mix-bar .seg { display: block; height: 100%; min-width: 2px; }\n.seg.remote { background: var(--mix-remote); }\n.seg.hybrid {\n  background:\n    repeating-linear-gradient(135deg, var(--mix-hybrid) 0 4px, rgba(255, 255, 255, 0.45) 4px 6px);\n}\n.seg.onsite {\n  background:\n    radial-gradient(circle, var(--paper) 1.1px, transparent 1.2px) 0 0 / 6px 6px,\n    var(--mix-onsite);\n}\n.mix-legend {\n  display: flex;\n  flex-wrap: wrap;\n  gap: var(--space-3) var(--space-4);\n  margin-top: var(--space-3);\n  color: var(--ink);\n  font-size: var(--text-sm);\n}\n.mix-legend b { font-weight: 700; font-variant-numeric: tabular-nums; }\n.mix-pct { color: var(--muted); font-weight: 700; font-variant-numeric: tabular-nums; }\n.sw {\n  display: inline-block;\n  width: 12px;\n  height: 12px;\n  border-radius: 3px;\n  margin-right: 6px;\n  vertical-align: -1px;\n  border: 1px solid var(--line);\n}\n.sw.remote { background: var(--mix-remote); }\n.sw.hybrid {\n  background:\n    repeating-linear-gradient(135deg, var(--mix-hybrid) 0 3px, var(--paper) 3px 5px);\n}\n.sw.onsite {\n  background:\n    radial-gradient(circle, var(--paper) 1px, transparent 1.1px) 0 0 / 5px 5px,\n    var(--mix-onsite);\n}\n.mix-empty {\n  margin: 0;\n  color: var(--muted);\n  font-size: var(--text-md);\n}\n\n.tops {\n  display: grid;\n  grid-template-columns: repeat(4, minmax(0, 1fr));\n  gap: 10px;\n}\n.top-card {\n  display: flex;\n  gap: 10px;\n  align-items: center;\n  text-align: left;\n  background: var(--sand);\n  border: 1px solid var(--line);\n  border-radius: var(--radius-lg);\n  padding: 10px var(--space-3);\n  cursor: pointer;\n  color: inherit;\n  transition: border-color 0.15s, background 0.15s;\n}\n.top-card:hover { border-color: var(--line-strong); background: var(--card); }\n.top-card .nm {\n  display: block;\n  font-weight: 600;\n  font-size: var(--text-md);\n  line-height: 1.25;\n}\n.top-card .ct { display: block; color: var(--muted); font-size: var(--text-xs); margin-top: 2px; }\n.top-card > span { min-width: 0; }\n\n.logo, .logo.ph {\n  width: 42px;\n  height: 42px;\n  border-radius: var(--radius-md);\n  flex-shrink: 0;\n  object-fit: cover;\n  background: var(--card);\n  border: 1px solid var(--line);\n}\n.logo.ph {\n  display: grid;\n  place-items: center;\n  background: hsl(var(--h, 24) 45% 26%);\n  color: #fff;\n  font-weight: 600;\n  font-size: var(--text-sm);\n  border: none;\n  letter-spacing: 0.02em;\n}\n.logo-wrap { display: grid; }\n.logo-wrap .logo { grid-area: 1 / 1; }\n\n.tabs {\n  display: flex;\n  flex-wrap: wrap;\n  gap: 6px;\n  margin-bottom: var(--space-4);\n}\n.tab {\n  background: transparent;\n  border: 1px solid var(--line);\n  color: var(--ink);\n  padding: 8px var(--space-3);\n  border-radius: var(--radius-pill);\n  cursor: pointer;\n  font-size: var(--text-sm);\n  font-weight: 600;\n}\n.tab:hover { border-color: var(--line-strong); }\n.tab.active,\n.tab[aria-selected=\"true\"] {\n  background: var(--fill);\n  border-color: var(--fill);\n  color: var(--on-fill);\n}\n.toolbar {\n  display: flex;\n  flex-wrap: wrap;\n  gap: var(--space-2);\n  align-items: center;\n  margin-bottom: var(--space-4);\n}\n.toolbar input[type=\"search\"],\n.toolbar select {\n  background: var(--sand);\n  border: 1px solid var(--line);\n  color: var(--ink);\n  border-radius: var(--radius-md);\n  padding: 10px var(--space-3);\n  font-size: var(--text-md);\n}\n.toolbar input[type=\"search\"] { flex: 1 1 200px; min-width: 0; }\n.chip-filters { display: flex; flex-wrap: wrap; gap: 6px; }\n.chip {\n  background: var(--card);\n  border: 1px solid var(--line);\n  color: var(--ink);\n  padding: 7px 10px;\n  border-radius: var(--radius-pill);\n  font-size: var(--text-xs);\n  cursor: pointer;\n}\n.chip:hover { border-color: var(--line-strong); }\n.chip.on,\n.chip[aria-pressed=\"true\"] {\n  background: var(--fill);\n  border-color: var(--fill);\n  color: var(--on-fill);\n}\n.meta-line { color: var(--muted); font-size: var(--text-sm); margin-left: auto; }\n\n.company-list { display: flex; flex-direction: column; gap: var(--space-2); }\n.company-card {\n  background: var(--card);\n  border: 1px solid var(--line);\n  border-radius: var(--radius-lg);\n  overflow: hidden;\n}\n.company-bar {\n  display: flex;\n  align-items: stretch;\n  gap: var(--space-2);\n  padding-right: var(--space-2);\n}\n.company-toggle {\n  flex: 1;\n  min-width: 0;\n  display: grid;\n  grid-template-columns: auto minmax(0, 1.1fr) minmax(0, 1.4fr) auto auto;\n  gap: var(--space-3);\n  align-items: center;\n  padding: var(--space-3) var(--space-2) var(--space-3) var(--space-4);\n  cursor: pointer;\n  background: transparent;\n  border: 0;\n  color: inherit;\n  text-align: left;\n  border-radius: var(--radius-md);\n}\n.company-toggle:hover { background: var(--sand); }\n.company-meta { min-width: 0; display: block; }\n.company-meta .name,\n.company-meta .sub { display: block; }\n.company-meta .name {\n  font-weight: 600;\n  font-size: var(--text-lg);\n  white-space: nowrap;\n  overflow: hidden;\n  text-overflow: ellipsis;\n}\n.company-meta .sub { color: var(--muted); font-size: var(--text-xs); margin-top: 2px; }\n.count-pill {\n  justify-self: end;\n  padding: 0;\n  background: transparent;\n  border: 0;\n  color: var(--ink);\n  font-size: var(--text-sm);\n  font-weight: 500;\n  line-height: 1.45;\n  white-space: nowrap;\n}\n.count-pill .stat {\n  font-weight: 700;\n  font-variant-numeric: tabular-nums;\n}\n.chev {\n  width: 8px;\n  height: 8px;\n  border-right: 1px solid var(--muted);\n  border-bottom: 1px solid var(--muted);\n  transform: rotate(-45deg);\n  margin: 0 6px 2px 2px;\n  transition: transform 0.18s ease;\n}\n.company-card.open .chev { transform: rotate(45deg); margin-top: 2px; }\n\n.badges { display: flex; flex-wrap: wrap; gap: 5px; justify-content: flex-end; }\n.badge {\n  font-size: var(--text-xs);\n  padding: 3px 8px;\n  border-radius: var(--radius-pill);\n  font-weight: 600;\n  white-space: nowrap;\n  letter-spacing: 0.01em;\n}\n.badge.viewed { background: var(--teal-soft); color: var(--teal); }\n.badge.cv { background: var(--blue-soft); color: var(--blue); }\n.badge.repost { background: var(--gold-soft); color: var(--gold); }\n.badge.closed { background: var(--closed-soft); color: var(--closed); border: 1px solid var(--line); }\n.badge.warn { background: var(--rose-soft); color: var(--rose); }\n.badge.repost-nv {\n  background: var(--repost-soft);\n  color: var(--repost);\n  border: 1px solid var(--line);\n  font-weight: 600;\n}\n.badge.unseen {\n  background: var(--paper);\n  color: var(--ink);\n  border: 1px solid var(--line);\n  font-weight: 600;\n}\n.badge.yes { background: var(--yes-soft); color: var(--yes); }\n\n.job-list { display: none; border-top: 1px solid var(--line); background: var(--sand); }\n.company-card.open .job-list { display: block; }\n.job-row {\n  display: grid;\n  grid-template-columns: minmax(0, 1fr) auto auto minmax(0, 260px);\n  gap: 10px;\n  align-items: center;\n  padding: var(--space-3) var(--space-4) var(--space-3) 68px;\n  border-bottom: 1px solid var(--line);\n  font-size: var(--text-md);\n}\n.job-row:last-child { border-bottom: none; }\n.job-row .title {\n  font-weight: 600;\n  line-height: 1.35;\n  min-width: 0;\n  overflow: hidden;\n}\n.job-row .title a {\n  text-decoration: underline;\n  text-underline-offset: 3px;\n  display: block;\n  white-space: nowrap;\n  overflow: hidden;\n  text-overflow: ellipsis;\n}\n.job-row .title .muted,\n.when,\n.status {\n  color: var(--muted);\n  white-space: nowrap;\n  overflow: hidden;\n  text-overflow: ellipsis;\n}\n.when, .status { font-size: var(--text-sm); }\n.job-row .badges { justify-content: flex-end; min-width: 0; }\n.job-row .badges .badge {\n  max-width: 100%;\n  overflow: hidden;\n  text-overflow: ellipsis;\n}\n\n.highlight-list { display: flex; flex-direction: column; gap: var(--space-2); }\n.hl-item {\n  display: flex;\n  gap: var(--space-3);\n  align-items: flex-start;\n  background: var(--card);\n  border: 1px solid var(--line);\n  border-radius: var(--radius-lg);\n  padding: var(--space-3) var(--space-4);\n}\n.hl-item .info { flex: 1; min-width: 0; }\n.hl-item .co { font-weight: 600; }\n.hl-item .jt { color: var(--muted); font-size: var(--text-md); margin-top: 3px; line-height: 1.4; }\n.hl-item .jt a { text-decoration: underline; text-underline-offset: 3px; color: var(--ink); }\n.hl-item .st { font-size: var(--text-sm); margin-top: 4px; color: var(--muted); }\n.group-label {\n  color: var(--muted);\n  font-size: var(--text-xs);\n  letter-spacing: 0.04em;\n  margin: var(--space-2) 0 2px 4px;\n}\n\n.gallery {\n  display: grid;\n  grid-template-columns: repeat(auto-fill, minmax(210px, 1fr));\n  gap: 10px;\n}\n.gal-card {\n  background: var(--sand);\n  border: 1px solid var(--line);\n  border-radius: 18px;\n  padding: var(--space-4);\n  display: flex;\n  flex-direction: column;\n  align-items: flex-start;\n  gap: var(--space-3);\n  cursor: pointer;\n  min-height: 148px;\n  color: inherit;\n  text-align: left;\n}\n.gal-card:hover { border-color: var(--line-strong); background: var(--card); }\n.gal-card .logo, .gal-card .logo.ph { width: 52px; height: 52px; border-radius: 14px; }\n.gal-card .txt { display: block; min-width: 0; }\n.gal-card .n { display: block; font-size: var(--text-md); font-weight: 600; line-height: 1.3; }\n.gal-card .c { display: block; }\n.gal-card .c { color: var(--muted); font-size: var(--text-xs); margin-top: 3px; }\n\n.empty, .empty-boot {\n  text-align: center;\n  color: var(--muted);\n  padding: var(--space-6) var(--space-4);\n  border: 1px dashed var(--line);\n  border-radius: var(--radius-lg);\n  background: var(--sand);\n}\n.empty-boot { margin: var(--space-7) auto; max-width: 32rem; }\n.empty-title {\n  margin: 0 0 var(--space-2);\n  color: var(--ink);\n  font-size: var(--text-xl);\n  font-weight: 600;\n}\n.empty-boot p { margin: 0; }\n\nfooter.colophon {\n  margin-top: var(--space-5);\n  padding: var(--space-2) 0 0;\n  color: var(--muted);\n  font-size: var(--text-sm);\n  line-height: 1.55;\n  display: flex;\n  flex-wrap: wrap;\n  gap: var(--space-2) var(--space-5);\n  justify-content: space-between;\n  align-items: flex-end;\n}\n.credit-block { text-align: right; }\n.credit-block a { color: var(--accent-text); font-weight: 600; }\n.credit-name { font-weight: 600; color: var(--ink); }\n.credit-sep { margin: 0 6px; }\n\n.toolbar-actions { display: flex; gap: var(--space-2); align-items: center; flex-wrap: wrap; }\n.btn-json {\n  background: var(--card);\n  border: 1px solid var(--line);\n  color: var(--ink);\n  padding: 8px var(--space-3);\n  border-radius: var(--radius-md);\n  font-size: var(--text-sm);\n  cursor: pointer;\n  font-weight: 600;\n}\n.btn-json:hover { border-color: var(--line-strong); }\n.btn-co-pdf {\n  flex-shrink: 0;\n  align-self: center;\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  width: 28px;\n  height: 28px;\n  background: transparent;\n  border: 0;\n  color: var(--muted);\n  padding: 0;\n  border-radius: var(--radius-sm);\n  cursor: pointer;\n}\n.btn-co-pdf:hover {\n  color: var(--ink);\n  background: var(--sand);\n}\n.btn-co-pdf-ico { display: block; width: 12px; height: 12px; }\n\n:focus-visible {\n  outline: 2px solid var(--focus);\n  outline-offset: 2px;\n}\n.toolbar input[type=\"search\"]:focus-visible,\n.toolbar select:focus-visible {\n  outline: 2px solid var(--focus);\n  outline-offset: 2px;\n  border-color: var(--focus);\n}\n\n@media (max-width: 860px) {\n  .hero { padding: var(--space-5) var(--space-4) var(--space-4); border-radius: var(--radius-xl); }\n  .festive-panel { grid-template-columns: 200px minmax(0, 1fr); gap: var(--space-4); }\n  .festive-list > div { grid-template-columns: 1fr; gap: 4px; }\n  .funnel, .tops { grid-template-columns: 1fr 1fr; }\n  .job-row { grid-template-columns: 1fr; padding-left: var(--space-4); gap: 4px; }\n  .company-toggle { grid-template-columns: auto minmax(0, 1fr) auto auto; }\n  .company-toggle .badges { grid-column: 2 / -1; justify-content: flex-start; }\n}\n@media (max-width: 560px) {\n  .wrap { padding: var(--space-4) var(--space-3) var(--space-6); }\n  .hero-top { flex-direction: column; align-items: stretch; }\n  .hero-art { flex: none; width: 260px; margin: 0 auto; }\n  .hero-stats, .duo, .festive-panel, .tops { grid-template-columns: 1fr; }\n  .festive-tree { width: 220px; margin: 0 auto; }\n  .meta-line { margin-left: 0; width: 100%; }\n  .credit-block { text-align: left; width: 100%; }\n  .panel-head { flex-direction: column; align-items: flex-start; }\n  .panel-head.arsiv-head { flex-direction: row; align-items: center; }\n  .company-toggle { grid-template-columns: auto minmax(0, 1fr) auto; }\n  .count-pill { grid-column: 3; grid-row: 1; }\n  .chev { display: none; }\n}\n@media (max-width: 420px) {\n  .hero h1 { font-size: 1.45rem; }\n  .toolbar input[type=\"search\"] { flex-basis: 100%; }\n  .funnel { grid-template-columns: 1fr; }\n  .tab { font-size: var(--text-xs); }\n}\n\n@media (prefers-reduced-motion: reduce) {\n  html { scroll-behavior: auto; }\n  .step .fill, .top-card, .gal-card, .chev { transition: none; }\n}\n\n.panel-hidden { display: none !important; }\n\n.print-root { display: none; }\n.print-doc { font-family: var(--font-sans); color: #1d2226; background: #fff; }\n.print-doc h1 { font-family: inherit; font-size: 1.6rem; margin: 0 0 6px; font-weight: 600; }\n.print-doc .print-meta { color: #3d4c5c; font-size: 0.85rem; margin-bottom: 18px; }\n.print-kpis {\n  display: grid;\n  grid-template-columns: repeat(5, minmax(0, 1fr));\n  gap: 8px;\n  margin-bottom: 20px;\n}\n.print-kpi {\n  border: 1px solid #d6e0e8;\n  border-radius: 10px;\n  padding: 8px 10px;\n  background: #fff;\n}\n.print-kpi .k { font-size: 0.68rem; color: #3d4c5c; text-transform: uppercase; letter-spacing: 0.04em; }\n.print-kpi .n { font-weight: 700; font-variant-numeric: tabular-nums; font-size: 1.35rem; margin-top: 4px; color: #1d2226; }\n.print-doc h2 { font-size: 1rem; margin: 18px 0 8px; }\n.print-note { font-size: 0.75rem; color: #3d4c5c; margin: 0 0 12px; }\n.print-tops { margin: 0 0 16px; padding-left: 18px; font-size: 0.88rem; }\n.print-tops li { margin: 3px 0; page-break-inside: avoid; }\n.print-table { width: 100%; border-collapse: collapse; font-size: 0.72rem; }\n.print-table th, .print-table td {\n  border: 1px solid #d6e0e8;\n  padding: 6px 8px;\n  text-align: left;\n  vertical-align: top;\n  color: #1d2226;\n}\n.print-table th { background: #f3f8fc; font-weight: 600; }\n.print-table tr { page-break-inside: avoid; }\n.print-co-head { display: flex; gap: 14px; align-items: center; margin-bottom: 14px; }\n.print-co-head .logo, .print-co-head .logo.ph { width: 52px; height: 52px; border-radius: 12px; }\n.print-co-head .name { font-family: inherit; font-weight: 600; font-size: 1.45rem; }\n.print-co-head .sub { color: #3d4c5c; font-size: 0.85rem; margin-top: 2px; }\n.print-job {\n  border: 1px solid #d6e0e8;\n  border-radius: 10px;\n  padding: 10px 12px;\n  margin-bottom: 8px;\n  page-break-inside: avoid;\n  background: #fff;\n}\n.print-job .jt { font-weight: 600; font-size: 0.92rem; }\n.print-job .meta { color: #3d4c5c; font-size: 0.8rem; margin-top: 4px; }\n.print-job .badges { margin-top: 8px; justify-content: flex-start; }\n.print-credit { margin-top: 22px; font-size: 0.75rem; color: #3d4c5c; }\n\n@media print {\n  @page { size: A4; margin: 12mm; }\n  :root { color-scheme: light; }\n  html, body {\n    background: #fff !important;\n    color: #1d2226 !important;\n    -webkit-print-color-adjust: exact;\n    print-color-adjust: exact;\n  }\n  body[data-print-mode] .wrap,\n  body[data-print-mode] .empty-boot { display: none !important; }\n  body[data-print-mode] .print-root { display: block !important; }\n  .btn-co-pdf { display: none !important; }\n  .badge, .print-table th, .seg {\n    -webkit-print-color-adjust: exact;\n    print-color-adjust: exact;\n  }\n  .print-kpis { grid-template-columns: repeat(5, minmax(0, 1fr)); }\n}\n", statusJs: "/**\n * Shared application status — single source of truth for results, scrape, and job badges.\n * Classic script (global BasvuruStatus) + CommonJS for node tests.\n */\n(function (root) {\n  'use strict';\n\n  var CLOSED_PHRASE = 'Art\\u0131k ba\\u015fvuru kabul etmiyor';\n  var YENIDEN_RE = /yeniden\\s+(?:yay\\u0131n|payla\\u015f)/i;\n  var REL_UNIT = 'dakika|saat|g\\u00fcn|hafta|ay|y\\u0131l';\n\n  var STATUS = {\n    CV: 'cv',\n    VIEWED: 'viewed',\n    REPOST_UNSEEN: 'repostUnseen',\n    UNSEEN: 'unseen',\n  };\n\n  /*\n   * Kısa etiketler. Anahtarlar (cv, viewed, repostUnseen, unseen) sabit.\n   * unseen, gönderilip henüz görüntülenmeyen başvuru:\n   * \"Başvuru gönderildi fakat görüntülenmedi.\"\n   * \"Başvurular kapandı\" bir durum anahtarı değil: closed bayrağı.\n   * Kapalı ilan, gönderilip görüntülenmeyen başvurunun metnini değiştirmez.\n   * Rozet metni badges-core CLOSED_STATUS içindedir.\n   */\n  var LABELS = {\n    cv: 'CV indirildi',\n    viewed: 'G\\u00f6r\\u00fcnt\\u00fclendi',\n    repostUnseen: 'G\\u00f6r\\u00fcnt\\u00fclenmeden yeniden yay\\u0131nland\\u0131',\n    unseen: 'Ba\\u015fvuru g\\u00f6nderildi fakat g\\u00f6r\\u00fcnt\\u00fclenmedi.',\n  };\n\n  var CSS_CLASS = {\n    cv: 'cv',\n    viewed: 'viewed',\n    repostUnseen: 'repost-nv',\n    unseen: 'unseen',\n  };\n\n  /**\n   * LinkedIn writes the same row in several ways (\"2 hafta \\u00f6nce ba\\u015fvurdu\", \"2 hf. \\u00f6nce\",\n   * \"Applied 2w ago\"). Every parser reads one form: \"<n> <birim> \\u00f6nce [ba\\u015fvurdu|yay\\u0131nlad\\u0131|...]\".\n   */\n  var UNIT_TR = [\n    [/^(?:minutes?|mins?|m|dakika|dak|dk)$/i, 'dakika'],\n    [/^(?:hours?|hrs?|h|saat|sa)$/i, 'saat'],\n    [/^(?:days?|d|g\\u00fcn|gn|g)$/i, 'g\\u00fcn'],\n    [/^(?:weeks?|wks?|w|hafta|hft|hf)$/i, 'hafta'],\n    [/^(?:months?|mos?|ay)$/i, 'ay'],\n    [/^(?:years?|yrs?|y|y\\u0131l|yl)$/i, 'y\\u0131l'],\n  ];\n  var EN_AGE_RE =\n    /(?:\\b(applied|submitted|reposted|posted)\\s*:?\\s*(?:on\\s+linkedin\\s+)?)?\\b(\\d+|an?|one)\\s*(minutes?|mins?|m|hours?|hrs?|h|days?|d|weeks?|wks?|w|months?|mos?|years?|yrs?|y)\\.?\\s+ago\\b/gi;\n  var EN_WORD_RE = /\\b(applied|submitted|reposted|posted)\\s+(just now|today|yesterday)\\b/gi;\n  var TR_ABBR_RE = /(\\d+)\\s*(dak|dk|sa|gn|g|hft|hf|yl)\\.?\\s+\\u00f6nce/gi;\n  var TR_WORD_RE = /(az \\u00f6nce|bug\\u00fcn|d\\u00fcn)\\s+(?=ba\\u015fvurdu|yeniden|yay\\u0131nla|payla\\u015f)/gi;\n\n  function unitTr(unit) {\n    for (var i = 0; i < UNIT_TR.length; i++) if (UNIT_TR[i][0].test(unit)) return UNIT_TR[i][1];\n    return unit;\n  }\n\n  function verbTr(verb) {\n    var v = String(verb || '').toLowerCase();\n    if (v === 'applied' || v === 'submitted') return ' ba\\u015fvurdu';\n    if (v === 'reposted') return ' yeniden yay\\u0131nlad\\u0131';\n    if (v === 'posted') return ' yay\\u0131nlad\\u0131';\n    return '';\n  }\n\n  function canonicalText(text) {\n    return String(text == null ? '' : text)\n      .replace(EN_AGE_RE, function (_, verb, n, unit) {\n        return (/^\\d+$/.test(n) ? n : '1') + ' ' + unitTr(unit) + ' \\u00f6nce' + verbTr(verb);\n      })\n      .replace(EN_WORD_RE, function (_, verb, word) {\n        var w = word.toLowerCase();\n        var age = w === 'yesterday' ? '1 g\\u00fcn' : w === 'today' ? '1 saat' : '1 dakika';\n        return age + ' \\u00f6nce' + verbTr(verb);\n      })\n      .replace(TR_ABBR_RE, function (_, n, unit) {\n        return n + ' ' + unitTr(unit) + ' \\u00f6nce';\n      })\n      .replace(TR_WORD_RE, function (_, word) {\n        var w = word.toLowerCase();\n        return (w === 'd\\u00fcn' ? '1 g\\u00fcn' : w === 'bug\\u00fcn' ? '1 saat' : '1 dakika') + ' \\u00f6nce ';\n      });\n  }\n\n  function ageHours(text) {\n    if (!text) return 1e12;\n    var s = canonicalText(text).toLowerCase();\n    var m = s.match(new RegExp('(\\\\d+)\\\\s*(' + REL_UNIT + ')', 'i'));\n    if (!m) return 1e9;\n    var n = parseInt(m[1], 10);\n    var unit = m[2];\n    if (unit.indexOf('dakika') === 0) return n / 60;\n    if (unit.indexOf('saat') === 0) return n;\n    if (unit.indexOf('g\\u00fcn') === 0) return n * 24;\n    if (unit.indexOf('hafta') === 0) return n * 24 * 7;\n    if (unit.indexOf('ay') === 0) return n * 24 * 30;\n    if (unit.indexOf('y\\u0131l') === 0) return n * 24 * 365;\n    return 1e9;\n  }\n\n  function detectCvDownloaded(blob) {\n    var s = String(blob || '');\n    if (!s) return false;\n    // Match per segment so neighbor-row bleed can't turn \"CV'yi g\\u00f6ster\" into a hit\n    // via another row's \"CV indirildi\" in the same mega-blob.\n    var parts = s.split(/\\n+|\\s*[|\\u00b7\\u2022]\\s*/);\n    var i;\n    for (i = 0; i < parts.length; i++) {\n      if (phraseIsCvDownloaded(parts[i])) return true;\n    }\n    return phraseIsCvDownloaded(s);\n  }\n\n  /** True only for employer-download phrases; never \"CV'yi g\\u00f6ster\" / \"\\u00d6zge\\u00e7mi\\u015fi g\\u00f6ster\". */\n  function phraseIsCvDownloaded(raw) {\n    var s = String(raw || '').replace(/\\s+/g, ' ').trim();\n    if (!s) return false;\n    // Applicant self-service CTAs — never employer download.\n    if (\n      /(?:cv|\\u00f6zge\\u00e7mi\\u015f|resume).{0,20}(?:g\\u00f6ster|goster|ekle|y\\u00fckle|yukle|view|show)/i.test(\n        s\n      ) &&\n      !/indirildi|downloaded/i.test(s)\n    ) {\n      return false;\n    }\n    if (!/indirildi|downloaded/i.test(s)) return false;\n    return (\n      /\\bcv(?:[\\u2019'\\u2018`]?(?:niz|n\\u0131z|iniz|iniz|yi|y\\u0131))?\\s+indirildi\\b/i.test(s) ||\n      /\\bcv\\s+indirildi\\b/i.test(s) ||\n      /\\u00f6zge\\u00e7mi\\u015f(?:iniz)?\\s+indirildi\\b/i.test(s) ||\n      /(?:resume|cv)\\s+downloaded\\b/i.test(s)\n    );\n  }\n\n  /**\n   * Employer viewed the application — never from \"g\\u00f6r\\u00fcnt\\u00fclenmeden\" /\n   * \"bak\\u0131lmadan\", never from LinkedIn job-card \"G\\u00f6r\\u00fcnt\\u00fclendi\",\n   * never from \"CV'yi g\\u00f6ster\".\n   */\n  function detectApplicationViewed(blob) {\n    var s = String(blob || '');\n    if (!s) return false;\n    if (/g\\u00f6r\\u00fcnt\\u00fclenmeden|bak\\u0131lmadan/i.test(s)) return false;\n    var parts = s.split(/\\n+|\\s*[|\\u00b7\\u2022]\\s*/);\n    var i;\n    for (i = 0; i < parts.length; i++) {\n      if (phraseIsApplicationViewed(parts[i])) return true;\n    }\n    return phraseIsApplicationViewed(s);\n  }\n\n  function phraseIsApplicationViewed(raw) {\n    var s = String(raw || '').replace(/\\s+/g, ' ').trim();\n    if (!s) return false;\n    if (/g\\u00f6r\\u00fcnt\\u00fclenmeden|bak\\u0131lmadan/i.test(s)) return false;\n    // Lone \"G\\u00f6r\\u00fcnt\\u00fclendi\" (job-card applicant view) — not employer.\n    if (/^g\\u00f6r\\u00fcnt\\u00fclendi$/i.test(s)) return false;\n    return (\n      /ba\\u015fvuru(?:nuz)?\\s+g\\u00f6r\\u00fcnt\\u00fclendi(?!\\w)/i.test(s) ||\n      /application\\s+viewed/i.test(s)\n    );\n  }\n\n  function detectClosed(blob) {\n    var s = String(blob || '');\n    return s.indexOf(CLOSED_PHRASE) !== -1 || /no longer (accepting|taking) applications/i.test(s);\n  }\n\n  function detectYenidenPhrase(blob) {\n    return YENIDEN_RE.test(String(blob || ''));\n  }\n\n  function hay(app) {\n    return [\n      app.rawStatus || '',\n      app.publishedAt || '',\n      app.postingStatus || '',\n      app.rawBlob || '',\n      app.trackerText || '',\n    ].join(' ');\n  }\n\n  /** Prefer publishedAt; else parse relative publish/repost from postingStatus. */\n  function resolvePublishedAt(app) {\n    if (app.publishedAt) return String(app.publishedAt);\n    var ps = String(app.postingStatus || '');\n    var m = ps.match(\n      new RegExp(\n        '(\\\\d+\\\\s+(?:' +\n          REL_UNIT +\n          ')\\\\s+\\\\u00f6nce(?:\\\\s+yeniden)?\\\\s+(?:yay\\\\u0131nla(?:d\\\\u0131|nd\\\\u0131)|payla\\\\u015ft\\\\u0131))',\n        'i'\n      )\n    );\n    if (m) return m[1].replace(/\\s+/g, ' ').trim();\n    if (/yay\\u0131nla|payla\\u015f/i.test(ps)) return ps;\n    return '';\n  }\n\n  /**\n   * Publish/repost is STRICTLY newer than apply (smaller age in hours).\n   * Equal ages (e.g. both \"1 hafta \\u00f6nce\") are NOT after-apply.\n   */\n  function isRepublishedAfterApply(app) {\n    var appliedAt = app.appliedAt || '';\n    var publishedAt = resolvePublishedAt(app);\n    if (!appliedAt || !publishedAt) return false;\n    var pubH = ageHours(publishedAt);\n    var appH = ageHours(appliedAt);\n    if (!(pubH < 1e9 && appH < 1e9)) return false;\n    return pubH < appH;\n  }\n\n  function hasCv(app) {\n    // Prefer rawStatus when present so corrections recompute without trusting stale booleans.\n    if (app.rawStatus != null && String(app.rawStatus).length) {\n      return detectCvDownloaded(app.rawStatus);\n    }\n    if (app.cvDownloaded === true) return true;\n    return detectCvDownloaded(hay(app));\n  }\n\n  function hasViewed(app) {\n    if (app.rawStatus != null && String(app.rawStatus).length) {\n      return detectApplicationViewed(app.rawStatus);\n    }\n    var h = hay(app);\n    if (/g\\u00f6r\\u00fcnt\\u00fclenmeden|bak\\u0131lmadan/i.test(h)) return false;\n    if (app.applicationViewed === true) return true;\n    return detectApplicationViewed(h);\n  }\n\n  function isClosedApp(app) {\n    if (app.closed === true) return true;\n    return detectClosed(hay(app)) || detectClosed(app.postingStatus || '');\n  }\n\n  /**\n   * Exactly ONE primary status, priority: cv > viewed > repostUnseen > unseen.\n   * Closed is a separate secondary flag.\n   */\n  function applicationStatus(app) {\n    var a = app || {};\n    var closed = isClosedApp(a);\n    var id;\n    if (hasCv(a)) id = STATUS.CV;\n    else if (hasViewed(a)) id = STATUS.VIEWED;\n    else if (isRepublishedAfterApply(a)) id = STATUS.REPOST_UNSEEN;\n    else id = STATUS.UNSEEN;\n\n    return {\n      id: id,\n      label: LABELS[id],\n      cssClass: CSS_CLASS[id],\n      closed: closed,\n      seen: id === STATUS.CV || id === STATUS.VIEWED,\n      repostUnseen: id === STATUS.REPOST_UNSEEN,\n    };\n  }\n\n  /**\n   * LinkedIn renders a verified posting's title twice, with a hidden\n   * \"(Do\\u011frulanm\\u0131\\u015f i\\u015f ilan\\u0131)\" note in between. Keep the title once.\n   */\n  function cleanJobTitle(title) {\n    var t = String(title == null ? '' : title).replace(/\\s+/g, ' ').trim();\n    var m = t.match(/^(.*?)\\s*\\((?:do\\u011frulanm\\u0131\\u015f(?: i\\u015f)? ilan\\u0131?|verified(?: job)?(?: post(?:ing)?)?)\\)\\s*(.*)$/i);\n    return m ? m[1] || m[2] : t;\n  }\n\n  function enrichApplication(app) {\n    var next = Object.assign({}, app);\n    if (next.jobTitle) next.jobTitle = cleanJobTitle(next.jobTitle);\n    // When rawStatus exists, refresh booleans from it before status pick.\n    if (next.rawStatus != null && String(next.rawStatus).length) {\n      next.cvDownloaded = detectCvDownloaded(next.rawStatus);\n      next.applicationViewed = detectApplicationViewed(next.rawStatus);\n    }\n    var st = applicationStatus(next);\n    next.statusId = st.id;\n    next.statusLabel = st.label;\n    next.repostedWithoutView = st.id === STATUS.REPOST_UNSEEN;\n    next.closed = st.closed;\n    if (st.id === STATUS.CV) next.cvDownloaded = true;\n    if (st.id === STATUS.VIEWED) next.applicationViewed = true;\n    if (st.id === STATUS.UNSEEN || st.id === STATUS.REPOST_UNSEEN) {\n      if (next.rawStatus != null && String(next.rawStatus).length) {\n        next.cvDownloaded = detectCvDownloaded(next.rawStatus);\n        next.applicationViewed = detectApplicationViewed(next.rawStatus);\n      }\n    }\n    return next;\n  }\n\n  function summarizeStatuses(apps) {\n    var counts = { cv: 0, viewed: 0, repostUnseen: 0, unseen: 0 };\n    var closed = 0;\n    var list = apps || [];\n    for (var i = 0; i < list.length; i++) {\n      var st = applicationStatus(list[i]);\n      counts[st.id] += 1;\n      if (st.closed) closed += 1;\n    }\n    return {\n      counts: counts,\n      closed: closed,\n      total: list.length,\n      seen: counts.cv + counts.viewed,\n      notSeen: counts.unseen + counts.repostUnseen,\n      anyRepostUnseen: counts.repostUnseen > 0,\n      majorityUnseen: list.length > 0 && counts.unseen + counts.repostUnseen > list.length / 2,\n    };\n  }\n\n  /** Job-search card overlay flags for a company. */\n  function companyOverlayFlags(apps) {\n    var sum = summarizeStatuses(apps);\n    return {\n      anyRepostUnseen: sum.anyRepostUnseen,\n      majorityUnseen: sum.majorityUnseen,\n      summary: sum,\n    };\n  }\n\n  var api = {\n    STATUS: STATUS,\n    LABELS: LABELS,\n    CSS_CLASS: CSS_CLASS,\n    CLOSED_PHRASE: CLOSED_PHRASE,\n    YENIDEN_RE: YENIDEN_RE,\n    canonicalText: canonicalText,\n    ageHours: ageHours,\n    detectCvDownloaded: detectCvDownloaded,\n    detectApplicationViewed: detectApplicationViewed,\n    phraseIsCvDownloaded: phraseIsCvDownloaded,\n    phraseIsApplicationViewed: phraseIsApplicationViewed,\n    detectClosed: detectClosed,\n    detectYenidenPhrase: detectYenidenPhrase,\n    resolvePublishedAt: resolvePublishedAt,\n    isRepublishedAfterApply: isRepublishedAfterApply,\n    applicationStatus: applicationStatus,\n    cleanJobTitle: cleanJobTitle,\n    enrichApplication: enrichApplication,\n    summarizeStatuses: summarizeStatuses,\n    companyOverlayFlags: companyOverlayFlags,\n    isClosed: isClosedApp,\n  };\n\n  root.BasvuruStatus = api;\n  if (typeof module !== 'undefined' && module.exports) {\n    module.exports = api;\n  }\n})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this);\n", resultsJs: "'use strict';\n\n/**\n * Extension results page. Loads basvuruSnapshot from chrome.storage.local.\n * All status badges derive from BasvuruStatus.applicationStatus only.\n */\n\nconst S = globalThis.BasvuruStatus;\nif (!S) throw new Error('status.js must load before results.js');\n\nconst STORAGE_SNAPSHOT = 'basvuruSnapshot';\nconst CLOSED = S.CLOSED_PHRASE;\nconst COVERAGE_NOTE =\n  'Bu sayılar yalnızca LinkedIn’deki görüntülenmeleri ve CV indirmelerini kapsar. Firmalar 3. parti hizmetler kullanıyor, sana e-postayla dönüyor veya bildirim gitmeden CV’ni indiriyor olabilir.';\n\nlet apps = [];\nlet meta = {};\nlet lastSnapshot = null;\n\nfunction companyName(a) {\n  const n = (a.company || '').trim();\n  return n || '(Bilinmeyen \\u015firket)';\n}\nfunction statusOf(a) {\n  return S.applicationStatus(a);\n}\nfunction isClosed(a) {\n  return S.isClosed(a) || (a.postingStatus || '').includes(CLOSED);\n}\nfunction isResponseYes(a) {\n  return String(a.response || '').toLowerCase() === 'yes';\n}\nfunction workBucket(wt) {\n  const s = String(wt || '').toLowerCase();\n  if (/uzak|remote/.test(s)) return 'remote';\n  if (/hybrid|hibrit/.test(s)) return 'hybrid';\n  if (/\\u015f yerinde|onsite|on-?site|ofis|i\\u015f yerinde/.test(s)) return 'onsite';\n  return null;\n}\nfunction ageHours(text) {\n  return S.ageHours(text);\n}\nfunction pctLabel(n, d) {\n  if (!d) return '%0';\n  const v = (100 * n) / d;\n  if (v === 0) return '%0';\n  const s = v >= 10 ? String(Math.round(v)) : v.toFixed(1).replace('.', ',');\n  return '%' + s;\n}\nfunction shortWhen(s) {\n  return String(s || '')\n    .replace(/\\s*ba\\u015fvurdu\\s*$/i, '')\n    .trim();\n}\nfunction cleanLoc(a) {\n  const loc = (a.location || '').replace(/\\s*[\\u2022\\u00b7]\\s*$/, '').trim();\n  const wt = a.workType || '';\n  return [loc, wt].filter(Boolean).join(' \\u00b7 ');\n}\nfunction statusLabel(a) {\n  if (isClosed(a)) return '';\n  return a.postingStatus || '\\u2014';\n}\nfunction hue(name) {\n  let h = 0;\n  for (const c of String(name || '')) h = (h * 33 + c.charCodeAt(0)) % 360;\n  return h;\n}\nfunction setText(id, value) {\n  const el = document.getElementById(id);\n  if (el) el.textContent = value;\n}\nfunction withStatSpans(value) {\n  return esc(value).replace(/(%?\\d[\\d.,]*)/g, '<span class=\"stat\">$1</span>');\n}\nfunction setStatText(id, value) {\n  const el = document.getElementById(id);\n  if (el) el.innerHTML = withStatSpans(value);\n}\nfunction esc(s) {\n  return String(s ?? '').replace(/[&<>\"']/g, (c) =>\n    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '\"': '&quot;', \"'\": '&#39;' }[c])\n  );\n}\nfunction initials(name) {\n  const parts = String(name || '')\n    .replace(/[()]/g, '')\n    .trim()\n    .split(/\\s+/)\n    .filter(Boolean);\n  if (!parts.length) return '?';\n  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();\n  return (parts[0][0] + parts[1][0]).toUpperCase();\n}\nfunction allowedJobHref(url) {\n  const A = globalThis.BasvuruUrlAllow;\n  const s = String(url || '').trim();\n  if (!s || !A) return '';\n  if (typeof A.safeJobUrl === 'function') {\n    const out = A.safeJobUrl(s);\n    return out ? String(out) : '';\n  }\n  if (typeof A.isAllowedJobUrl !== 'function' || !A.isAllowedJobUrl(s)) return '';\n  return s;\n}\nfunction allowedLogoSrc(url) {\n  const A = globalThis.BasvuruUrlAllow;\n  const s = String(url || '').trim();\n  if (!s || !A) return '';\n  if (typeof A.safeLogoUrl === 'function') {\n    const out = A.safeLogoUrl(s);\n    return out ? String(out) : '';\n  }\n  if (typeof A.isAllowedLogoUrl !== 'function' || !A.isAllowedLogoUrl(s)) return '';\n  return s;\n}\nfunction logoEl(url, name) {\n  const safe = allowedLogoSrc(url);\n  const ph =\n    '<span class=\"logo ph\" style=\"--h:' +\n    hue(name) +\n    ';' +\n    (safe ? 'display:none' : '') +\n    '\">' +\n    esc(initials(name)) +\n    '</span>';\n  if (safe) {\n    return (\n      '<img class=\"logo\" src=\"' +\n      esc(safe) +\n      '\" alt=\"\" loading=\"lazy\" referrerpolicy=\"no-referrer\">' +\n      ph\n    );\n  }\n  return ph;\n}\nfunction blankAnchorHtml(href, text) {\n  return (\n    '<a href=\"' +\n    esc(href) +\n    '\" target=\"_blank\" rel=\"noopener noreferrer\">' +\n    esc(text) +\n    '</a>'\n  );\n}\nfunction formatDisplayStamp(display, iso) {\n  const raw = String(display || '').trim();\n  if (/^\\d{2}\\.\\d{2}\\.\\d{4}/.test(raw) && !/TRT/i.test(raw)) return raw;\n  const wall = raw.match(/(\\d{4})-(\\d{2})-(\\d{2})(?:[ T](\\d{2}):(\\d{2}))?/);\n  if (wall && (/TRT/i.test(raw) || !iso)) {\n    return wall[3] + '.' + wall[2] + '.' + wall[1] + (wall[4] ? ' ' + wall[4] + ':' + wall[5] : '');\n  }\n  const src = iso || (/^\\d{4}-\\d{2}-\\d{2}T/.test(raw) ? raw : '');\n  if (src) {\n    const d = new Date(src);\n    if (!isNaN(d.getTime())) {\n      return new Intl.DateTimeFormat('tr-TR', {\n        timeZone: 'Europe/Istanbul',\n        day: '2-digit',\n        month: '2-digit',\n        year: 'numeric',\n        hour: '2-digit',\n        minute: '2-digit',\n        hour12: false,\n      }).format(d);\n    }\n  }\n  return raw || '\\u2014';\n}\n\nconst state = { view: 'companies', q: '', sort: 'count-desc', filters: new Set() };\n\nfunction passesFilters(a) {\n  const st = statusOf(a);\n  if (state.filters.has('viewed') && st.id !== 'viewed' && st.id !== 'cv') return false;\n  if (state.filters.has('cv') && st.id !== 'cv') return false;\n  if (\n    state.filters.has('repost') &&\n    st.id !== 'repostUnseen' &&\n    !S.detectYenidenPhrase([a.publishedAt, a.postingStatus].join(' '))\n  )\n    return false;\n  if (state.filters.has('repost-nv') && st.id !== 'repostUnseen') return false;\n  if (state.q) {\n    const q = state.q.toLowerCase();\n    const postingHay = isClosed(a) ? '' : a.postingStatus || '';\n    const hay = [companyName(a), a.jobTitle || '', a.location || '', postingHay]\n      .join(' ')\n      .toLowerCase();\n    if (!hay.includes(q)) return false;\n  }\n  return true;\n}\n\nfunction groupByCompany(list) {\n  const map = new Map();\n  for (const a of list) {\n    const name = companyName(a);\n    if (!map.has(name)) {\n      map.set(name, {\n        name,\n        logo: null,\n        apps: [],\n        anySeen: false,\n        anyYes: false,\n        newestAge: Infinity,\n        oldestAge: -Infinity,\n      });\n    }\n    const g = map.get(name);\n    g.apps.push(a);\n    const st = statusOf(a);\n    if (st.seen) g.anySeen = true;\n    if (isResponseYes(a)) g.anyYes = true;\n    const age = ageHours(a.appliedAt);\n    if (age < g.newestAge) g.newestAge = age;\n    if (age > g.oldestAge) g.oldestAge = age;\n  }\n  for (const g of map.values()) {\n    const counts = new Map();\n    for (const a of g.apps) {\n      const u = allowedLogoSrc(a.companyLogoUrl);\n      if (!u) continue;\n      counts.set(u, (counts.get(u) || 0) + 1);\n    }\n    g.logo = counts.size\n      ? [...counts.entries()].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))[0][0]\n      : null;\n    g.summary = S.summarizeStatuses(g.apps);\n  }\n  return [...map.values()];\n}\n\nfunction sortGroups(groups) {\n  const s = state.sort;\n  return groups.sort((a, b) => {\n    if (s === 'name-asc') return a.name.localeCompare(b.name, 'tr');\n    if (s === 'newest') return a.newestAge - b.newestAge || b.apps.length - a.apps.length;\n    if (s === 'oldest') return b.oldestAge - a.oldestAge || a.apps.length - b.apps.length;\n    if (s === 'viewed-first') {\n      const av = a.anySeen ? 1 : 0;\n      const bv = b.anySeen ? 1 : 0;\n      if (bv !== av) return bv - av;\n      return b.apps.length - a.apps.length || a.name.localeCompare(b.name, 'tr');\n    }\n    if (b.apps.length !== a.apps.length) return b.apps.length - a.apps.length;\n    return a.name.localeCompare(b.name, 'tr');\n  });\n}\nfunction sortAppsInGroup(list) {\n  const dir = state.sort === 'oldest' ? -1 : 1;\n  return [...list].sort((a, b) => dir * (ageHours(a.appliedAt) - ageHours(b.appliedAt)));\n}\nfunction newestWhen(list) {\n  const newest = [...list].sort((a, b) => ageHours(a.appliedAt) - ageHours(b.appliedAt))[0];\n  return shortWhen((newest && newest.appliedAt) || '');\n}\n\n/** Primary status badge (+ response secondary). */\nfunction badgesForApp(a) {\n  const st = statusOf(a);\n  const b = ['<span class=\"badge ' + st.cssClass + '\">' + esc(st.label) + '</span>'];\n  if (isResponseYes(a)) b.push('<span class=\"badge yes\">Yan\\u0131t al\\u0131nd\\u0131</span>');\n  return b.join('');\n}\n\n/** Company row: honest count chips from child statuses. */\nfunction badgesForGroup(g) {\n  const c = (g.summary && g.summary.counts) || S.summarizeStatuses(g.apps).counts;\n  const b = [];\n  if (c.cv) b.push('<span class=\"badge cv\">' + c.cv + ' CV indirildi</span>');\n  if (c.viewed) b.push('<span class=\"badge viewed\">' + c.viewed + ' g\\u00f6r\\u00fcnt\\u00fclendi</span>');\n  if (c.unseen) b.push('<span class=\"badge unseen\">' + c.unseen + ' g\\u00f6r\\u00fcnt\\u00fclenmedi</span>');\n  if (c.repostUnseen)\n    b.push(\n      '<span class=\"badge repost-nv\">' +\n        c.repostUnseen +\n        ' g\\u00f6r\\u00fcnt\\u00fclenmeden yeniden yay\\u0131n</span>'\n    );\n  if (g.anyYes) b.push('<span class=\"badge yes\">Yan\\u0131t al\\u0131nd\\u0131</span>');\n  return b.join('');\n}\n\nfunction openCompany(name) {\n  state.view = 'companies';\n  state.q = name === '(Bilinmeyen \\u015firket)' ? '' : name;\n  const qEl = document.getElementById('q');\n  if (qEl) qEl.value = state.q;\n  document.querySelectorAll('#main-tabs .tab').forEach((t) => {\n    const on = t.dataset.view === 'companies';\n    t.classList.toggle('active', on);\n    t.setAttribute('aria-selected', on ? 'true' : 'false');\n    t.tabIndex = on ? 0 : -1;\n  });\n  render();\n  const ar = document.getElementById('arsiv');\n  if (ar) {\n    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;\n    ar.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });\n  }\n  setTimeout(() => {\n    document.querySelectorAll('#view-companies .company-card').forEach((c) => {\n      const n = (c.querySelector('.name') && c.querySelector('.name').textContent) || '';\n      const head = c.querySelector('.company-toggle');\n      if (n === name) {\n        c.classList.add('open');\n        if (head) head.setAttribute('aria-expanded', 'true');\n      }\n    });\n  }, 0);\n}\n\nfunction renderTops() {\n  const groups = groupByCompany(apps).sort(\n    (a, b) => b.apps.length - a.apps.length || a.name.localeCompare(b.name, 'tr')\n  );\n  const root = document.getElementById('tops');\n  if (!root) return;\n  root.innerHTML = groups\n    .slice(0, 8)\n    .map(\n      (g) =>\n        '<button type=\"button\" class=\"top-card\" data-company=\"' +\n        esc(g.name) +\n        '\">' +\n        '<span class=\"logo-wrap\">' +\n        logoEl(g.logo, g.name) +\n        '</span><span><span class=\"nm\">' +\n        esc(g.name) +\n        '</span><span class=\"ct\"><span class=\"stat\">' +\n        g.apps.length +\n        '</span> ba\\u015fvuru</span></span></button>'\n    )\n    .join('');\n  root.querySelectorAll('.top-card').forEach((card) => {\n    card.addEventListener('click', () => openCompany(card.dataset.company));\n  });\n}\n\nfunction applicationCountText(n) {\n  return '<span class=\"stat\">' + n + '</span> ba\\u015fvuru';\n}\n\nfunction renderCompanies(groups) {\n  const root = document.getElementById('view-companies');\n  if (!root) return;\n  if (!groups.length) {\n    root.innerHTML = '<div class=\"empty\">Se\\u00e7ili filtrelere uyan \\u015firket yok.</div>';\n    return;\n  }\n  root.innerHTML = groups\n    .map((g) => {\n      const jobs = sortAppsInGroup(g.apps)\n        .map((a) => {\n          const href = allowedJobHref(a.jobUrl);\n          const title = href\n            ? blankAnchorHtml(href, a.jobTitle || '\\u0130lan')\n            : esc(a.jobTitle || '\\u0130lan');\n          return (\n            '<div class=\"job-row\"><div class=\"title\">' +\n            title +\n            '<div class=\"muted\">' +\n            esc(cleanLoc(a)) +\n            '</div></div><div class=\"when\">' +\n            esc(shortWhen(a.appliedAt) || '\\u2014') +\n            '</div><div class=\"status\">' +\n            esc(statusLabel(a)) +\n            '</div><div class=\"badges\">' +\n            badgesForApp(a) +\n            '</div></div>'\n          );\n        })\n        .join('');\n      const newest = newestWhen(g.apps);\n      const pdfLabel = 'Bu \\u015firketteki ba\\u015fvurular\\u0131n\\u0131 PDF olarak indir';\n      return (\n        '<article class=\"company-card\" data-company=\"' +\n        esc(g.name) +\n        '\"><div class=\"company-bar\"><button type=\"button\" class=\"company-toggle\" aria-expanded=\"false\">' +\n        '<span class=\"logo-wrap\">' +\n        logoEl(g.logo, g.name) +\n        '</span>' +\n        '<span class=\"company-meta\"><span class=\"name\">' +\n        esc(g.name) +\n        '</span>' +\n        '<span class=\"sub\">' +\n        (newest ? 'Son ba\\u015fvuru ' + esc(newest) : g.apps.length + ' ba\\u015fvuru') +\n        '</span></span>' +\n        '<span class=\"badges\">' +\n        badgesForGroup(g) +\n        '</span>' +\n        '<span class=\"count-pill\">' +\n        applicationCountText(g.apps.length) +\n        '</span>' +\n        '<span class=\"chev\" aria-hidden=\"true\"></span></button>' +\n        '<button type=\"button\" class=\"btn-co-pdf\" data-company=\"' +\n        esc(g.name) +\n        '\" aria-label=\"' +\n        esc(pdfLabel) +\n        '\">' +\n        '<svg class=\"btn-co-pdf-ico\" width=\"12\" height=\"12\" viewBox=\"0 0 16 16\" aria-hidden=\"true\" focusable=\"false\">' +\n        '<path fill=\"currentColor\" d=\"M8 1.5a.75.75 0 0 1 .75.75v6.19l2.22-2.22a.75.75 0 1 1 1.06 1.06l-3.5 3.5a.75.75 0 0 1-1.06 0l-3.5-3.5a.75.75 0 0 1 1.06-1.06l2.22 2.22V2.25A.75.75 0 0 1 8 1.5zm-5 10a.75.75 0 0 0 0 1.5h10a.75.75 0 0 0 0-1.5H3z\"/>' +\n        '</svg></button></div><div class=\"job-list\">' +\n        jobs +\n        '</div></article>'\n      );\n    })\n    .join('');\n\n  root.querySelectorAll('.company-toggle').forEach((head) => {\n    const toggle = () => {\n      const card = head.closest('.company-card');\n      const open = card.classList.toggle('open');\n      head.setAttribute('aria-expanded', open ? 'true' : 'false');\n    };\n    head.addEventListener('click', toggle);\n  });\n  root.querySelectorAll('.btn-co-pdf').forEach((btn) => {\n    btn.addEventListener('click', (e) => {\n      e.preventDefault();\n      e.stopPropagation();\n      printCompanyPdf(btn.getAttribute('data-company'));\n    });\n  });\n}\n\nfunction renderGroupedHighlight(targetId, predicate, emptyMsg) {\n  const filtered = apps.filter((a) => predicate(a) && passesFilters(a));\n  const groups = sortGroups(groupByCompany(filtered));\n  const root = document.getElementById(targetId);\n  if (!root) return;\n  if (!groups.length) {\n    root.innerHTML = '<div class=\"empty\">' + esc(emptyMsg) + '</div>';\n    return;\n  }\n  root.innerHTML = groups\n    .map((g) => {\n      const items = sortAppsInGroup(g.apps)\n        .map((a) => {\n          const href = allowedJobHref(a.jobUrl);\n          const title = href\n            ? blankAnchorHtml(href, a.jobTitle || '\\u0130lan')\n            : esc(a.jobTitle || '\\u0130lan');\n          return (\n            '<div class=\"hl-item\"><div class=\"logo-wrap\">' +\n            logoEl(g.logo, g.name) +\n            '</div><div class=\"info\">' +\n            '<div class=\"co\">' +\n            esc(g.name) +\n            '</div><div class=\"jt\">' +\n            title +\n            ' \\u00b7 ' +\n            esc(shortWhen(a.appliedAt)) +\n            '</div><div class=\"st\">' +\n            esc([statusLabel(a), cleanLoc(a)].filter(Boolean).join(' \\u00b7 ')) +\n            '</div><div class=\"badges\" style=\"margin-top:8px;justify-content:flex-start\">' +\n            badgesForApp(a) +\n            '</div></div></div>'\n          );\n        })\n        .join('');\n      const header =\n        g.apps.length > 1\n          ? '<div class=\"group-label\"><span class=\"stat\">' + g.apps.length + '</span> ba\\u015fvuru \\u00b7 ' + esc(g.name) + '</div>'\n          : '';\n      return header + items;\n    })\n    .join('');\n}\n\nfunction renderGallery(groups) {\n  const root = document.getElementById('view-gallery');\n  if (!root) return;\n  if (!groups.length) {\n    root.innerHTML = '<div class=\"empty\">Se\\u00e7ili filtrelere uyan \\u015firket yok.</div>';\n    return;\n  }\n  root.innerHTML = groups\n    .map((g) => {\n      const sum = g.summary || S.summarizeStatuses(g.apps);\n      const bits = ['<span class=\"stat\">' + g.apps.length + '</span> ba\\u015fvuru'];\n      if (sum.counts.cv) bits.push('<span class=\"stat\">' + sum.counts.cv + '</span> CV indirildi');\n      if (sum.counts.viewed) bits.push('<span class=\"stat\">' + sum.counts.viewed + '</span> g\\u00f6r\\u00fcnt\\u00fclendi');\n      if (sum.counts.unseen) bits.push('<span class=\"stat\">' + sum.counts.unseen + '</span> g\\u00f6r\\u00fcnt\\u00fclenmedi');\n      if (sum.counts.repostUnseen)\n        bits.push('<span class=\"stat\">' + sum.counts.repostUnseen + '</span> g\\u00f6r\\u00fcnt\\u00fclenmeden yeniden yay\\u0131n');\n      return (\n        '<button type=\"button\" class=\"gal-card\" data-company=\"' +\n        esc(g.name) +\n        '\">' +\n        '<span class=\"logo-wrap\">' +\n        logoEl(g.logo, g.name) +\n        '</span><span class=\"txt\">' +\n        '<span class=\"n\">' +\n        esc(g.name) +\n        '</span><span class=\"c\">' +\n        bits.join(' \\u00b7 ') +\n        '</span></span></button>'\n      );\n    })\n    .join('');\n  root.querySelectorAll('.gal-card').forEach((card) => {\n    card.addEventListener('click', () => openCompany(card.dataset.company));\n  });\n}\n\nfunction setVisiblePanels() {\n  const map = {\n    companies: 'view-companies',\n    viewed: 'view-viewed',\n    cv: 'view-cv',\n    'repost-nv': 'view-repost-nv',\n    gallery: 'view-gallery',\n  };\n  Object.keys(map).forEach((k) => {\n    const el = document.getElementById(map[k]);\n    if (el) el.classList.toggle('panel-hidden', state.view !== k);\n  });\n}\n\nfunction renderMix() {\n  const counts = { remote: 0, hybrid: 0, onsite: 0 };\n  for (const a of apps) {\n    const b = workBucket(a.workType);\n    if (b) counts[b] += 1;\n  }\n  const known = counts.remote + counts.hybrid + counts.onsite;\n  const root = document.getElementById('mix');\n  if (!root) return;\n  if (!known) {\n    root.innerHTML = '<p class=\"mix-empty\">\\u00c7al\\u0131\\u015fma \\u015fekli bilgisi yok.</p>';\n    return;\n  }\n  const seg = (key) => {\n    if (!counts[key]) return '';\n    return '<span class=\"seg ' + key + '\" style=\"width:' + (counts[key] / known) * 100 + '%\"></span>';\n  };\n  const bits = [\n    ['Uzaktan', counts.remote],\n    ['Hibrit', counts.hybrid],\n    ['\\u0130\\u015f yerinde', counts.onsite],\n  ];\n  const aria = bits.map((pair) => pair[0] + ' ' + pair[1] + ' (' + pctLabel(pair[1], known) + ')').join(', ');\n  const legend = [\n    ['remote', 'Uzaktan'],\n    ['hybrid', 'Hibrit'],\n    ['onsite', '\\u0130\\u015f yerinde'],\n  ]\n    .map(\n      (pair) =>\n        '<span><i class=\"sw ' +\n        pair[0] +\n        '\" aria-hidden=\"true\"></i>' +\n        pair[1] +\n        ' <b>' +\n        counts[pair[0]] +\n        '</b> <span class=\"mix-pct\">' +\n        pctLabel(counts[pair[0]], known) +\n        '</span></span>'\n    )\n    .join('');\n  root.innerHTML =\n    '<div class=\"mix-bar\" role=\"img\" aria-label=\"' +\n    esc(aria) +\n    '\">' +\n    seg('remote') +\n    seg('hybrid') +\n    seg('onsite') +\n    '</div>' +\n    '<div class=\"mix-legend\">' +\n    legend +\n    '</div>';\n}\n\n/** Months back from the scan day; LinkedIn only gives \"3 ay önce\", so a month is the finest honest step. */\nfunction monthBucket(a) {\n  const h = ageHours(a.appliedAt);\n  return h >= 1e9 ? -1 : Math.min(12, Math.floor(h / 720));\n}\n\nfunction renderTimeline() {\n  const root = document.getElementById('timeline');\n  if (!root) return;\n  const rows = Array.from({ length: 13 }, () => ({ seen: 0, unseen: 0 }));\n  let undated = 0;\n  for (const a of apps) {\n    const i = monthBucket(a);\n    if (i < 0) undated += 1;\n    else rows[i][statusOf(a).seen ? 'seen' : 'unseen'] += 1;\n  }\n  setText('zaman-note', undated ? undated + ' başvurunun tarihi okunamadı.' : 'Tarama gününden kaç ay önce.');\n  let last = 12;\n  while (last > 0 && !(rows[last].seen + rows[last].unseen)) last -= 1;\n  const cols = rows.slice(0, last + 1).map((r, i) => ({\n    seen: r.seen,\n    unseen: r.unseen,\n    total: r.seen + r.unseen,\n    short: i === 0 ? '&lt;1 ay' : i === 12 ? '1 yıl+' : i + ' ay',\n    long: i === 0 ? '1 aydan yeni' : i === 12 ? '1 yıl ve öncesi' : i + ' ay önce',\n  })).reverse();\n  const max = Math.max(1, ...cols.map((c) => c.total));\n  if (undated === apps.length) {\n    root.innerHTML = '<p class=\"mix-empty\">Tarih bilgisi yok.</p>';\n    return;\n  }\n  root.innerHTML =\n    '<div class=\"tl-legend\"><span><i class=\"sw seen\"></i>Görüntülendi</span><span><i class=\"sw unseen\"></i>Görüntülenmedi</span></div>' +\n    '<div class=\"tl\" style=\"--n:' + cols.length + '\">' +\n    cols.map((c) =>\n      '<div class=\"tl-col\" tabindex=\"0\" role=\"img\" aria-label=\"' +\n      esc(c.long + ': ' + c.total + ' başvuru, ' + c.seen + ' görüntülendi, ' + c.unseen + ' görüntülenmedi') + '\">' +\n      '<div class=\"tl-plot\"><div class=\"tl-bar\" style=\"height:' + (c.total / max) * 100 + '%\"><b>' + (c.total || '') + '</b>' +\n      (c.unseen ? '<i class=\"unseen\" style=\"flex:' + c.unseen + '\"></i>' : '') +\n      (c.seen ? '<i class=\"seen\" style=\"flex:' + c.seen + '\"></i>' : '') +\n      '</div></div><span class=\"tl-x\">' + c.short + '</span>' +\n      '<span class=\"tl-tip\"><strong>' + c.long + '</strong>' + c.total + ' başvuru<br>' + c.seen + ' görüntülendi (' + pctLabel(c.seen, c.total) + ')<br>' + c.unseen + ' görüntülenmedi</span></div>'\n    ).join('') +\n    '</div><details class=\"tl-table\"><summary>Tablo olarak gör</summary><table><thead><tr><th>Dönem</th><th>Başvuru</th><th>Görüntülendi</th><th>Görüntülenmedi</th></tr></thead><tbody>' +\n    cols.map((c) => '<tr><td>' + c.long + '</td><td>' + c.total + '</td><td>' + c.seen + '</td><td>' + c.unseen + '</td></tr>').join('') +\n    '</tbody></table></details>';\n}\n\nfunction renderRanks() {\n  const groups = groupByCompany(apps)\n    .filter((g) => (g.apps[0].company || '').trim())\n    .map((g) => ({ g, n: g.apps.length, seen: g.apps.filter((a) => statusOf(a).seen).length }));\n  const fill = (id, list, text, empty) => {\n    const root = document.getElementById(id);\n    if (!root) return;\n    root.innerHTML = list.slice(0, 5).map((x) =>\n      '<button type=\"button\" class=\"rank-row\" data-company=\"' + esc(x.g.name) + '\"><span class=\"logo-wrap\">' + logoEl(x.g.logo, x.g.name) +\n      '</span><span class=\"nm\">' + esc(x.g.name) + '</span><span class=\"ct\">' + withStatSpans(text(x)) + '</span></button>'\n    ).join('') || '<p class=\"mix-empty\">' + empty + '</p>';\n    root.querySelectorAll('.rank-row').forEach((b) => b.addEventListener('click', () => openCompany(b.dataset.company)));\n  };\n  fill('rank-seen', groups.filter((x) => x.seen).sort((a, b) => b.seen - a.seen || a.n - b.n),\n    (x) => x.seen + ' / ' + x.n + ' görüntülendi', 'Henüz görüntülenen başvuru yok.');\n  fill('rank-silent', groups.filter((x) => !x.seen && x.n > 1).sort((a, b) => b.n - a.n),\n    (x) => x.n + ' başvuru', 'Böyle bir firma yok. Bu iyi haber.');\n}\n\nfunction renderFestive() {\n  const F = globalThis.BasvuruFestive;\n  const art = document.getElementById('hero-art');\n  const panel = document.getElementById('festive-panel');\n  if (!F || !art || !panel || !F.active() || !art.hidden) return;\n  art.innerHTML = F.scene();\n  document.getElementById('festive-tree').innerHTML = F.jobTree();\n  art.hidden = false;\n  panel.hidden = false;\n}\n\nfunction renderHero() {\n  const sum = S.summarizeStatuses(apps);\n  const total = apps.length;\n  const cv = sum.counts.cv;\n  const seen = sum.seen;\n  const unseen = sum.notSeen;\n  const companies = new Set(apps.map(companyName)).size;\n  const repostNv = sum.counts.repostUnseen;\n\n  const rangeLabel = meta.rangeLabel || meta.range || 'Son tarama';\n  const scraped = formatDisplayStamp(meta.scrapedAtDisplay, meta.scrapedAt);\n  setText('kicker-range', rangeLabel);\n  setText('kicker-scraped', scraped);\n  setText('hero-total', total);\n  setText('hero-companies', companies);\n  setText('hero-viewed', seen);\n  setText('hero-cv', cv);\n  setText('unseen-box-num', unseen);\n  setStatText('unseen-box-sub', '/ ' + total + ' ba\\u015fvuru');\n  setText('seal-rate', pctLabel(seen, total));\n  setStatText('seal-sub', 'CV indirilenler dahil \\u00b7 ' + seen + ' / ' + total);\n  setText('fn-total', total);\n  setText('fn-viewed', seen);\n  setText('fn-cv', cv);\n  setText('fn-viewed-p', pctLabel(seen, total));\n  setText('fn-cv-p', pctLabel(cv, total));\n  setText('fn-repost', repostNv);\n  setText('fn-repost-p', pctLabel(repostNv, total));\n  setText('ft-seen', seen - cv);\n  setText('ft-cv', cv);\n  setText('ft-wait', unseen - repostNv);\n  setText('ft-again', repostNv);\n  setText('ft-scraped', scraped);\n  setText('ft-count', String(apps.length));\n  document.title = total + ' ba\\u015fvuru \\u2014 ' + rangeLabel + ' \\u2014 Ba\\u015fvuru \\u0130statistikleri';\n\n  requestAnimationFrame(() => {\n    const bars = { total, viewed: seen, cv, repost: repostNv };\n    document.querySelectorAll('[data-bar]').forEach((el) => {\n      const n = bars[el.dataset.bar] || 0;\n      el.style.width = n === 0 ? '0%' : Math.max(2.5, (n / total) * 100) + '%';\n    });\n  });\n  renderMix();\n  renderTimeline();\n  renderRanks();\n  renderTops();\n  renderFestive();\n}\n\nfunction render() {\n  setVisiblePanels();\n  const filteredApps = apps.filter(passesFilters);\n  const groups = sortGroups(groupByCompany(filteredApps));\n  if (state.view === 'companies') {\n    renderCompanies(groups);\n    setStatText('result-meta', groups.length + ' \\u015firket \\u00b7 ' + filteredApps.length + ' ba\\u015fvuru');\n  } else if (state.view === 'viewed') {\n    renderGroupedHighlight(\n      'view-viewed',\n      (a) => statusOf(a).id === 'viewed' || statusOf(a).id === 'cv',\n      'G\\u00f6r\\u00fcnt\\u00fclenen ba\\u015fvuru yok.'\n    );\n    setStatText(\n      'result-meta',\n      filteredApps.filter((a) => statusOf(a).seen).length + ' g\\u00f6r\\u00fcnt\\u00fclenen ba\\u015fvuru'\n    );\n  } else if (state.view === 'cv') {\n    renderGroupedHighlight('view-cv', (a) => statusOf(a).id === 'cv', 'CV indirilen ba\\u015fvuru yok.');\n    setStatText(\n      'result-meta',\n      filteredApps.filter((a) => statusOf(a).id === 'cv').length + ' CV indirilen ba\\u015fvuru'\n    );\n  } else if (state.view === 'repost-nv') {\n    renderGroupedHighlight(\n      'view-repost-nv',\n      (a) => statusOf(a).id === 'repostUnseen',\n      'G\\u00f6r\\u00fcnt\\u00fclenmeden yeniden yay\\u0131nlanan ba\\u015fvuru yok.'\n    );\n    setStatText(\n      'result-meta',\n      filteredApps.filter((a) => statusOf(a).id === 'repostUnseen').length + ' ba\\u015fvuru'\n    );\n  } else if (state.view === 'gallery') {\n    renderGallery(groups);\n    setStatText('result-meta', groups.length + ' \\u015firket');\n  }\n}\n\nfunction dateYmd(d) {\n  const x = d || new Date();\n  const y = x.getFullYear();\n  const m = String(x.getMonth() + 1).padStart(2, '0');\n  const day = String(x.getDate()).padStart(2, '0');\n  return y + '-' + m + '-' + day;\n}\n\nfunction companySlug(name) {\n  return String(name || '')\n    .toLowerCase()\n    .normalize('NFD')\n    .replace(/[\\u0300-\\u036f]/g, '')\n    .replace(/[^a-z0-9]+/g, '-')\n    .replace(/^-+|-+$/g, '')\n    .slice(0, 48) || 'sirket';\n}\n\nfunction downloadBlob(filename, blob) {\n  const a = document.createElement('a');\n  a.href = URL.createObjectURL(blob);\n  a.download = filename;\n  a.click();\n  setTimeout(() => URL.revokeObjectURL(a.href), 2000);\n}\n\nfunction printCreditHtml() {\n  return (\n    '<div class=\"print-credit\">Geli\\u015ftiren: Bora Ata T\\u00fcrko\\u011flu \\u00b7 ' +\n    '<a href=\"https://boraturkoglu.com\">boraturkoglu.com</a> \\u00b7 ' +\n    '<a href=\"https://www.linkedin.com/in/boracomet/\">LinkedIn</a> \\u00b7 ' +\n    '<a href=\"https://github.com/boracomet\">GitHub</a></div>'\n  );\n}\n\nfunction buildSummaryPrintHtml() {\n  const sum = S.summarizeStatuses(apps);\n  const groups = groupByCompany(apps).sort(\n    (a, b) => b.apps.length - a.apps.length || a.name.localeCompare(b.name, 'tr')\n  );\n  const rangeLabel = meta.rangeLabel || meta.range || 'Son tarama';\n  const scraped = formatDisplayStamp(meta.scrapedAtDisplay, meta.scrapedAt);\n  const tops = groups\n    .slice(0, 12)\n    .map((g) => '<li>' + esc(g.name) + ' \\u2014 <span class=\"stat\">' + g.apps.length + '</span> ba\\u015fvuru</li>')\n    .join('');\n  const rows = groups\n    .map((g) => {\n      const c = g.summary.counts;\n      return (\n        '<tr><td>' +\n        esc(g.name) +\n        '</td><td class=\"stat\">' +\n        g.apps.length +\n        '</td><td class=\"stat\">' +\n        c.cv +\n        '</td><td class=\"stat\">' +\n        c.viewed +\n        '</td><td class=\"stat\">' +\n        c.unseen +\n        '</td><td class=\"stat\">' +\n        c.repostUnseen +\n        '</td></tr>'\n      );\n    })\n    .join('');\n  return (\n    '<div class=\"print-doc\">' +\n    '<h1>Ba\\u015fvuru \\u00f6zeti</h1>' +\n    '<div class=\"print-meta\">' +\n    esc(rangeLabel) +\n    ' \\u00b7 Tarama: ' +\n    esc(scraped) +\n    '</div>' +\n    '<div class=\"print-kpis\">' +\n    '<div class=\"print-kpi\"><div class=\"k\">Toplam ba\\u015fvuru</div><div class=\"n\">' +\n    sum.total +\n    '</div></div>' +\n    '<div class=\"print-kpi\"><div class=\"k\">G\\u00f6r\\u00fcnt\\u00fclenen ba\\u015fvuru</div><div class=\"n\">' +\n    sum.seen +\n    '</div></div>' +\n    '<div class=\"print-kpi\"><div class=\"k\">CV indirilen</div><div class=\"n\">' +\n    sum.counts.cv +\n    '</div></div>' +\n    '<div class=\"print-kpi\"><div class=\"k\">Hi\\u00e7 g\\u00f6r\\u00fcnt\\u00fclenmeyen</div><div class=\"n\">' +\n    sum.notSeen +\n    '</div></div>' +\n    '<div class=\"print-kpi\"><div class=\"k\">G\\u00f6r\\u00fcnt\\u00fclenmeden yeniden yay\\u0131n</div><div class=\"n\">' +\n    sum.counts.repostUnseen +\n    '</div></div>' +\n    '</div>' +\n    '<p class=\"print-note\">G\\u00f6r\\u00fcnt\\u00fclenen ba\\u015fvuru, CV indirilenleri de kapsar. Hi\\u00e7 g\\u00f6r\\u00fcnt\\u00fclenmeyen say\\u0131s\\u0131, g\\u00f6r\\u00fcnt\\u00fclenmeden yeniden yay\\u0131nlananlar\\u0131 da kapsar.</p>' +\n    '<p class=\"print-note\">' + COVERAGE_NOTE + '</p>' +\n    '<h2>En \\u00e7ok ba\\u015fvurdu\\u011fun \\u015firketler</h2>' +\n    '<ol class=\"print-tops\">' +\n    tops +\n    '</ol>' +\n    '<h2>\\u015eirket tablosu</h2>' +\n    '<table class=\"print-table\"><thead><tr>' +\n    '<th>\\u015eirket</th><th>Ba\\u015fvuru</th><th>CV indirildi</th><th>G\\u00f6r\\u00fcnt\\u00fclendi (CV hari\\u00e7)</th>' +\n    '<th>G\\u00f6r\\u00fcnt\\u00fclenmedi</th><th>G\\u00f6r\\u00fcnt\\u00fclenmeden yeniden yay\\u0131n</th>' +\n    '</tr></thead><tbody>' +\n    rows +\n    '</tbody></table>' +\n    printCreditHtml() +\n    '</div>'\n  );\n}\n\nfunction buildCompanyPrintHtml(name) {\n  const groups = groupByCompany(apps.filter((a) => companyName(a) === name));\n  const g = groups[0];\n  if (!g) return '<div class=\"print-doc\">\\u015eirket bulunamad\\u0131.</div>';\n  const c = g.summary.counts;\n  const newest = newestWhen(g.apps);\n  const jobs = sortAppsInGroup(g.apps)\n    .map((a) => {\n      const st = statusOf(a);\n      return (\n        '<div class=\"print-job\">' +\n        '<div class=\"jt\">' +\n        esc(a.jobTitle || '\\u0130lan') +\n        '</div>' +\n        '<div class=\"meta\">' +\n        esc([cleanLoc(a), shortWhen(a.appliedAt), statusLabel(a)].filter(Boolean).join(' \\u00b7 ')) +\n        '</div>' +\n        '<div class=\"badges\"><span class=\"badge ' +\n        st.cssClass +\n        '\">' +\n        esc(st.label) +\n        '</span></div>' +\n        '</div>'\n      );\n    })\n    .join('');\n  return (\n    '<div class=\"print-doc\">' +\n    '<div class=\"print-co-head\">' +\n    '<div class=\"logo-wrap\">' +\n    logoEl(g.logo, g.name) +\n    '</div>' +\n    '<div><div class=\"name\">' +\n    esc(g.name) +\n    '</div><div class=\"sub\">' +\n    (newest ? 'Son ba\\u015fvuru ' + esc(newest) + ' \\u00b7 ' : '') +\n    '<span class=\"stat\">' +\n    g.apps.length +\n    '</span> ba\\u015fvuru</div></div></div>' +\n    '<div class=\"print-kpis\">' +\n    '<div class=\"print-kpi\"><div class=\"k\">Toplam ba\\u015fvuru</div><div class=\"n\">' +\n    g.apps.length +\n    '</div></div>' +\n    '<div class=\"print-kpi\"><div class=\"k\">G\\u00f6r\\u00fcnt\\u00fclenen ba\\u015fvuru</div><div class=\"n\">' +\n    (c.cv + c.viewed) +\n    '</div></div>' +\n    '<div class=\"print-kpi\"><div class=\"k\">CV indirilen</div><div class=\"n\">' +\n    c.cv +\n    '</div></div>' +\n    '<div class=\"print-kpi\"><div class=\"k\">Hi\\u00e7 g\\u00f6r\\u00fcnt\\u00fclenmeyen</div><div class=\"n\">' +\n    (c.unseen + c.repostUnseen) +\n    '</div></div>' +\n    '<div class=\"print-kpi\"><div class=\"k\">G\\u00f6r\\u00fcnt\\u00fclenmeden yeniden yay\\u0131n</div><div class=\"n\">' +\n    c.repostUnseen +\n    '</div></div>' +\n    '</div>' +\n    '<p class=\"print-note\">' + COVERAGE_NOTE + '</p>' +\n    '<h2>Ba\\u015fvurular</h2>' +\n    jobs +\n    printCreditHtml() +\n    '</div>'\n  );\n}\n\nfunction runPrint(mode, html, titleBase) {\n  const root = document.getElementById('print-root');\n  if (!root) return;\n  const prevTitle = document.title;\n  root.innerHTML = html;\n  root.hidden = false;\n  document.body.setAttribute('data-print-mode', mode);\n  document.title = titleBase;\n\n  const cleanup = () => {\n    document.body.removeAttribute('data-print-mode');\n    root.innerHTML = '';\n    root.hidden = true;\n    document.title = prevTitle;\n    window.removeEventListener('afterprint', cleanup);\n  };\n  window.addEventListener('afterprint', cleanup);\n  window.print();\n  // Safety net if afterprint never fires\n  setTimeout(() => {\n    if (document.body.getAttribute('data-print-mode') === mode) cleanup();\n  }, 120000);\n}\n\nfunction printSummaryPdf() {\n  if (!apps.length) return;\n  runPrint('summary', buildSummaryPrintHtml(), 'basvuru-ozet-' + dateYmd());\n}\n\nfunction printCompanyPdf(name) {\n  if (!name || !apps.length) return;\n  runPrint('company', buildCompanyPrintHtml(name), 'basvuru-' + companySlug(name) + '-' + dateYmd());\n}\n\nasync function fetchExtText(path) {\n  if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.getURL) {\n    const res = await fetch(chrome.runtime.getURL(path));\n    return res.text();\n  }\n  if (window.__BASVURU_ASSETS__) {\n    if (path === 'results.css' || path === 'tokens.css') return window.__BASVURU_ASSETS__.css || '';\n    if (path === 'status.js') return window.__BASVURU_ASSETS__.statusJs || '';\n    if (path === 'results.js') return window.__BASVURU_ASSETS__.resultsJs || '';\n  }\n  throw new Error('Kaynak dosya okunamad\\u0131');\n}\n\nasync function downloadHtmlReport() {\n  if (!lastSnapshot) return;\n  const Ex = globalThis.BasvuruExportHtml;\n  if (!Ex) {\n    console.error('export-html.js y\\u00fcklenmedi');\n    return;\n  }\n  let css;\n  let statusJs;\n  let resultsJs;\n  if (window.__BASVURU_ASSETS__ && window.__BASVURU_ASSETS__.css) {\n    css = window.__BASVURU_ASSETS__.css;\n    statusJs = window.__BASVURU_ASSETS__.statusJs;\n    resultsJs = window.__BASVURU_ASSETS__.resultsJs;\n  } else {\n    const parts = await Promise.all([\n      fetchExtText('tokens.css'),\n      fetchExtText('results.css'),\n      fetchExtText('status.js'),\n      fetchExtText('results.js'),\n    ]);\n    css = parts[0] + '\\n' + String(parts[1]).replace(/@import\\s+url\\([^)]+\\)\\s*;/g, '');\n    statusJs = parts[2];\n    resultsJs = parts[3];\n  }\n  const html = Ex.buildStandaloneHtml({\n    snapshot: lastSnapshot,\n    css: css,\n    statusJs: statusJs,\n    resultsJs: resultsJs,\n  });\n  downloadBlob(Ex.filenameForDate(new Date()), new Blob([html], { type: 'text/html;charset=utf-8' }));\n}\n\nfunction applySnapshot(snapshot) {\n  lastSnapshot = snapshot || null;\n  const empty = document.getElementById('boot-empty');\n  const app = document.getElementById('app');\n  if (!snapshot || !(snapshot.applications || []).length) {\n    if (empty) empty.classList.remove('panel-hidden');\n    if (app) app.classList.add('panel-hidden');\n    return;\n  }\n  if (empty) empty.classList.add('panel-hidden');\n  if (app) app.classList.remove('panel-hidden');\n  apps = (snapshot.applications || []).map((a) => S.enrichApplication(a));\n  const sum = S.summarizeStatuses(apps);\n  const kpis = Object.assign({}, snapshot.kpis || {}, {\n    total: apps.length,\n    viewed: sum.counts.viewed,\n    cvDownloaded: sum.counts.cv,\n    repostedWithoutView: sum.counts.repostUnseen,\n    uniqueCompanies:\n      snapshot.kpis && snapshot.kpis.uniqueCompanies != null\n        ? snapshot.kpis.uniqueCompanies\n        : new Set(apps.map(companyName)).size,\n  });\n  lastSnapshot = Object.assign({}, snapshot, { applications: apps, kpis: kpis });\n  meta = {\n    scrapedAt: snapshot.scrapedAt,\n    scrapedAtDisplay: snapshot.scrapedAtDisplay,\n    cutoff: snapshot.cutoff,\n    range: snapshot.range,\n    rangeLabel: snapshot.rangeLabel,\n    kpis: kpis,\n  };\n  renderHero();\n  render();\n}\n\nfunction bindLogoFallback() {\n  document.addEventListener(\n    'error',\n    (e) => {\n      const img = e.target;\n      if (!img || String(img.tagName || '').toUpperCase() !== 'IMG') return;\n      if (!img.classList || !img.classList.contains('logo')) return;\n      img.style.display = 'none';\n      const next = img.nextElementSibling;\n      if (next) next.style.display = 'grid';\n    },\n    true\n  );\n}\n\nfunction wireOnce() {\n  if (window.__basvuruResultsWired) return;\n  window.__basvuruResultsWired = true;\n  bindLogoFallback();\n\n  const qEl = document.getElementById('q');\n  if (qEl)\n    qEl.addEventListener('input', (e) => {\n      state.q = e.target.value.trim();\n      render();\n    });\n  const sortEl = document.getElementById('sort');\n  if (sortEl)\n    sortEl.addEventListener('change', (e) => {\n      state.sort = e.target.value;\n      render();\n    });\n  document.querySelectorAll('.chip').forEach((chip) => {\n    chip.addEventListener('click', () => {\n      const f = chip.dataset.filter;\n      if (state.filters.has(f)) {\n        state.filters.delete(f);\n        chip.classList.remove('on');\n        chip.setAttribute('aria-pressed', 'false');\n      } else {\n        state.filters.add(f);\n        chip.classList.add('on');\n        chip.setAttribute('aria-pressed', 'true');\n      }\n      render();\n    });\n  });\n  function selectTab(tab) {\n    state.view = tab.dataset.view;\n    document.querySelectorAll('#main-tabs .tab').forEach((t) => {\n      const on = t === tab;\n      t.classList.toggle('active', on);\n      t.setAttribute('aria-selected', on ? 'true' : 'false');\n      t.tabIndex = on ? 0 : -1;\n    });\n    render();\n  }\n  document.querySelectorAll('#main-tabs .tab').forEach((tab) => {\n    tab.addEventListener('click', () => selectTab(tab));\n    tab.addEventListener('keydown', (e) => {\n      const tabs = [...document.querySelectorAll('#main-tabs .tab')];\n      const i = tabs.indexOf(tab);\n      let next = null;\n      if (e.key === 'ArrowRight') next = tabs[(i + 1) % tabs.length];\n      else if (e.key === 'ArrowLeft') next = tabs[(i - 1 + tabs.length) % tabs.length];\n      else if (e.key === 'Home') next = tabs[0];\n      else if (e.key === 'End') next = tabs[tabs.length - 1];\n      if (!next) return;\n      e.preventDefault();\n      next.focus();\n      selectTab(next);\n    });\n  });\n  function closeExportMenu() {\n    const menu = document.querySelector('#arsiv .export-menu');\n    if (menu) menu.open = false;\n  }\n  const btnJson = document.getElementById('btn-json');\n  if (btnJson)\n    btnJson.addEventListener('click', () => {\n      closeExportMenu();\n      if (!lastSnapshot) return;\n      downloadBlob(\n        'basvuru-verisi-' + dateYmd() + '.json',\n        new Blob([JSON.stringify(lastSnapshot, null, 2)], { type: 'application/json' })\n      );\n    });\n  const btnHtml = document.getElementById('btn-html');\n  if (btnHtml)\n    btnHtml.addEventListener('click', () => {\n      closeExportMenu();\n      downloadHtmlReport().catch((err) => console.error(err));\n    });\n  const btnPdf = document.getElementById('btn-pdf');\n  if (btnPdf)\n    btnPdf.addEventListener('click', () => {\n      closeExportMenu();\n      printSummaryPdf();\n    });\n}\n\nwireOnce();\n\n/** Shown inside LinkedIn by results-view.js. */\nfunction wireEmbed() {\n  if (!/[?&]embed=1/.test(location.search) || window.parent === window) return;\n  document.documentElement.classList.add('embed');\n  const tell = (type) => window.parent.postMessage({ type }, 'https://www.linkedin.com');\n  tell('basvuru-results-ready');\n  document.addEventListener('keydown', (e) => {\n    if (e.key === 'Escape') tell('basvuru-results-close');\n  });\n}\nwireEmbed();\n\nfunction bootResults() {\n  if (window.__BASVURU_SNAPSHOT__) {\n    applySnapshot(window.__BASVURU_SNAPSHOT__);\n    return;\n  }\n  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {\n    chrome.storage.local.get(STORAGE_SNAPSHOT, (data) => {\n      applySnapshot(data[STORAGE_SNAPSHOT] || null);\n    });\n    if (chrome.storage.onChanged) {\n      chrome.storage.onChanged.addListener((changes, area) => {\n        if (area !== 'local' || !changes[STORAGE_SNAPSHOT]) return;\n        applySnapshot(changes[STORAGE_SNAPSHOT].newValue || null);\n      });\n    }\n  }\n}\n\nbootResults();\n" });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
      a.download = E.filenameForDate(new Date());
      a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
    },
    close: function () {},
  };
  /* scrape.js */
/**
 * Content script: Başvuruldu tracker panel + DOM scrape.
 * Prefer \uXXXX for non-ASCII. Saves to chrome.storage.local; opens "Sonu\u00e7lar\u0131m".
 */
(function basvuruExtensionScrape() {
  'use strict';

  if (window.__basvuruExtScrapeBound) return;
  window.__basvuruExtScrapeBound = true;

  const SAFETY_MIN_COUNT = 50;
  const CLOSED_PHRASE =
    (globalThis.BasvuruStatus && globalThis.BasvuruStatus.CLOSED_PHRASE) ||
    'Art\u0131k ba\u015fvuru kabul etmiyor';
  const REPOST_PHRASE = 'yeniden yay\u0131nlad\u0131';
  const REL_ONCE =
    '\\d+\\s+(?:dakika|saat|g\\u00fcn|hafta|ay|y\\u0131l)\\s+\\u00f6nce';
  const YENIDEN_RE =
    (globalThis.BasvuruStatus && globalThis.BasvuruStatus.YENIDEN_RE) ||
    /yeniden\s+(?:yay\u0131n|payla\u015f)/i;
  const PANEL_ID = 'basvuru-scrape-panel';
  const MAX_PAGES = 500;
  const SCAN_KEEP_OPEN =
    'Tarama bitene kadar bu sekmeyi a\u00e7\u0131k tut ve ba\u015fka sekmeye ge\u00e7me.';
  const CREDIT_NAME = 'Geli\u015ftiren: Bora Ata T\u00fcrko\u011flu';
  const STORAGE_PANEL_COLLAPSED = 'basvuruPanelCollapsed';
  const CREDIT_WEB = 'https://boraturkoglu.com';
  const CREDIT_LI = 'https://www.linkedin.com/in/boracomet/';
  const CREDIT_GH = 'https://github.com/boracomet';
  const STORAGE_RANGE = 'basvuruRange';
  const STORAGE_AUTOSTART = 'basvuruAutostart';
  const STORAGE_OPEN_PANEL = 'basvuruOpenPanel';
  const STORAGE_SNAPSHOT = 'basvuruSnapshot';
  const STORAGE_API_SAMPLE =
    (globalThis.BasvuruTrackerApi && globalThis.BasvuruTrackerApi.STORAGE_SAMPLE) || 'btApiSample';
  const API_MSG_SOURCE =
    (globalThis.BasvuruTrackerApi && globalThis.BasvuruTrackerApi.MSG_SOURCE) || 'basvuru-tracker-api';
  const COMPANY_SEP_RE = /\s*[\u00b7\u2022]\s*/;

  const RANGE_OPTS = [
    { id: '1m', months: 1, label: 'Son 1 ay' },
    { id: '3m', months: 3, label: 'Son 3 ay' },
    { id: '6m', months: 6, label: 'Son 6 ay' },
    { id: '1y', months: 12, label: 'Son 1 y\u0131l' },
    { id: 'all', months: null, label: 'T\u00fcm\u00fc' },
  ];

  function getScrapeDoc() {
    return document;
  }

  function reportCompanyName(a) {
    const n = (a && a.company ? String(a.company) : '').trim();
    return n || '(Bilinmeyen \u015firket)';
  }

  let scanGeneration = 0;
  let scanBound = 0;
  let activeScanToken = 0;
  let suppressScanStatus = false;
  const scanWaiters = new Set();

  function scanAbortError() {
    const err = new Error('aborted');
    err.code = 'aborted';
    err.name = 'ScanAborted';
    return err;
  }

  function isScanAbortedError(err) {
    return !!(err && (err.code === 'aborted' || err.name === 'ScanAborted'));
  }

  function wakeScanWaiters() {
    const list = Array.from(scanWaiters);
    scanWaiters.clear();
    for (let i = 0; i < list.length; i++) {
      try {
        list[i]();
      } catch (_) {}
    }
  }

  function beginScanGeneration() {
    scanGeneration += 1;
    wakeScanWaiters();
    scanBound = scanGeneration;
    activeScanToken = scanGeneration;
    suppressScanStatus = false;
    return scanGeneration;
  }

  function abortScanGeneration() {
    if (!scanBound || scanBound !== scanGeneration) return false;
    scanGeneration += 1;
    wakeScanWaiters();
    return true;
  }

  function endScanGeneration(token) {
    if (scanBound === token) scanBound = 0;
  }

  function throwIfScanAborted() {
    if (activeScanToken && activeScanToken !== scanGeneration) throw scanAbortError();
  }

  function bindScanAbort(fn) {
    if (!scanBound || scanBound !== scanGeneration) {
      try {
        fn();
      } catch (_) {}
      return function () {};
    }
    const wrapped = () => {
      scanWaiters.delete(wrapped);
      try {
        fn();
      } catch (_) {}
    };
    scanWaiters.add(wrapped);
    return function () {
      scanWaiters.delete(wrapped);
    };
  }

  function sleep(ms) {
    const token = scanBound;
    if (!token) return new Promise((r) => setTimeout(r, ms));
    return new Promise((resolve, reject) => {
      if (token !== scanGeneration) {
        reject(scanAbortError());
        return;
      }
      let timer = null;
      const wake = () => {
        if (timer != null) clearTimeout(timer);
        scanWaiters.delete(wake);
        reject(scanAbortError());
      };
      scanWaiters.add(wake);
      timer = setTimeout(() => {
        scanWaiters.delete(wake);
        if (token !== scanGeneration) reject(scanAbortError());
        else resolve();
      }, ms);
    });
  }

  /**
   * Sleep that ends as soon as the page changes (plus one short tick so the whole
   * update lands). `ms` is the longest wait, so callers must limit loops by time, not count.
   */
  async function waitForDom(ms) {
    let mo = null;
    let done = false;
    const changed = new Promise((resolve) => {
      mo = new MutationObserver(() => resolve(true));
      mo.observe(getScrapeDoc().body || getScrapeDoc(), { childList: true, subtree: true, characterData: true });
    });
    const until = Date.now() + ms;
    try {
      const ticks = (async () => {
        while (!done && Date.now() < until) await sleep(Math.min(100, Math.max(1, until - Date.now())));
        return false;
      })();
      if (await Promise.race([changed, ticks])) {
        ticks.catch(() => {});
        await sleep(15);
      }
    } finally {
      done = true;
      mo.disconnect();
    }
  }

  function ymd(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function formatTrtDisplay(date = new Date()) {
    return new Intl.DateTimeFormat('tr-TR', {
      timeZone: 'Europe/Istanbul',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(date);
  }

  function parseRelativeToDate(appliedAt, now = new Date()) {
    const P = globalThis.BasvuruTrackerParse;
    if (P && P.parseRelativeToDate) return P.parseRelativeToDate(appliedAt, now);
    if (!appliedAt) return null;
    const s = appliedAt.toLowerCase();
    const m = s.match(/(\d+)\s*(dakika|saat|g\u00fcn|hafta|ay|y\u0131l)/i);
    if (!m) return null;
    const n = parseInt(m[1], 10);
    const unit = m[2];
    const d = new Date(now.getTime());
    if (unit.startsWith('dakika')) d.setMinutes(d.getMinutes() - n);
    else if (unit.startsWith('saat')) d.setHours(d.getHours() - n);
    else if (unit.startsWith('g\u00fcn')) d.setDate(d.getDate() - n);
    else if (unit.startsWith('hafta')) d.setDate(d.getDate() - n * 7);
    else if (unit.startsWith('ay')) d.setMonth(d.getMonth() - n);
    else if (unit.startsWith('y\u0131l')) d.setFullYear(d.getFullYear() - n);
    else return null;
    return d;
  }

  /** Relative age in hours (smaller = more recent). */
  function relativeAgeHours(text) {
    if (globalThis.BasvuruStatus) return globalThis.BasvuruStatus.ageHours(text);
    if (!text) return 1e12;
    const s = String(text).toLowerCase();
    const m = s.match(/(\d+)\s*(dakika|saat|g\u00fcn|hafta|ay|y\u0131l)/i);
    if (!m) return 1e9;
    const n = parseInt(m[1], 10);
    const unit = m[2];
    if (unit.startsWith('dakika')) return n / 60;
    if (unit.startsWith('saat')) return n;
    if (unit.startsWith('g\u00fcn')) return n * 24;
    if (unit.startsWith('hafta')) return n * 24 * 7;
    if (unit.startsWith('ay')) return n * 24 * 30;
    if (unit.startsWith('y\u0131l')) return n * 24 * 365;
    return 1e9;
  }

  function detectApplicationViewed(blob) {
    if (globalThis.BasvuruStatus) return globalThis.BasvuruStatus.detectApplicationViewed(blob);
    const s = String(blob || '');
    if (/g\u00f6r\u00fcnt\u00fclenmeden|bak\u0131lmadan/i.test(s)) return false;
    return (
      /ba\u015fvuru(?:nuz)?\s+g\u00f6r\u00fcnt\u00fclendi(?!\w)/i.test(s) ||
      /application\s+viewed/i.test(s)
    );
  }

  function detectCvDownloaded(blob) {
    if (globalThis.BasvuruStatus) return globalThis.BasvuruStatus.detectCvDownloaded(blob);
    const s = String(blob || '');
    return (
      /\u00f6zge\u00e7mi\u015f(?:iniz)?\s+indirildi/i.test(s) ||
      /\bcv\s+indirildi/i.test(s) ||
      /resume\s+downloaded/i.test(s)
    );
  }

  function parseWorkTypeAndLocation(raw) {
    if (!raw) return { location: null, workType: null };
    let s = String(raw).replace(/\s+/g, ' ').trim();
    let workType = null;
    const wt = s.match(/\(([^)]*(?:Uzaktan|Hybrid|Hibrit|\u0130\u015f yerinde|Remote|On-?site|Hybrid)[^)]*)\)/i);
    if (wt) {
      workType = wt[1].trim();
      s = s.replace(wt[0], '').trim();
    }
    return { location: s || null, workType };
  }

  function canonicalText(text) {
    const S = globalThis.BasvuruStatus;
    return S && S.canonicalText ? S.canonicalText(text) : String(text == null ? '' : text);
  }

  function isMetaLeaf(t) {
    if (!t) return true;
    return (
      /\u00f6nce\s+ba\u015fvurdu/i.test(t) ||
      /yay\u0131nla(?:d\u0131|nd\u0131)/i.test(t) ||
      /payla\u015ft\u0131/i.test(t) ||
      /\u00f6zge\u00e7mi\u015f|cv[\u2019']?y[i\u0131]\s+g[o\u00f6]ster|cv\s+indirildi|resume\s+downloaded/i.test(t) ||
      /ba\u015fvuru(?:nuz)?\s+g\u00f6r\u00fcnt\u00fclendi|application\s+(?:viewed|sent|submitted)/i.test(t) ||
      /g\u00f6r\u00fcnt\u00fclenmeden|bak\u0131lmadan/i.test(t) ||
      t.includes(CLOSED_PHRASE) ||
      /no longer (accepting|taking) applications/i.test(t) ||
      /^(Evet|Hay\u0131r|Yes|No)$/i.test(t)
    );
  }

  function hasCompanySep(t) {
    return COMPANY_SEP_RE.test(t);
  }

  function stripTitlePrefixFromCompany(jobTitle, company) {
    if (!company) return null;
    const c = String(company).replace(/\s+/g, ' ').trim();
    const t = (jobTitle || '').replace(/\s+/g, ' ').trim();
    if (!t || isMetaLeaf(t)) return c;
    if (c === t) return null;
    if (c.startsWith(t + ' ')) return c.slice(t.length + 1).trim() || null;
    if (c.startsWith(t) && c.length > t.length) return c.slice(t.length).trim() || null;
    return c;
  }

  function companyFromLogo(logo) {
    if (!logo) return null;
    const alt = String(logo.alt || logo.getAttribute?.('alt') || '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!alt || alt.length < 2 || alt.length > 140) return null;
    if (/^(logo|image|photo|avatar)$/i.test(alt)) return null;
    return alt.replace(/\s+logo$/i, '').trim() || null;
  }

  function imgSrcCandidates(img) {
    if (!img) return [];
    return [
      img.currentSrc,
      img.src,
      img.getAttribute?.('src'),
      img.getAttribute?.('data-delayed-url'),
      img.getAttribute?.('data-src'),
      img.getAttribute?.('data-ghost-url'),
    ]
      .map((raw) => String(raw || '').trim())
      .filter(Boolean);
  }

  function isRealCompanyLogoUrl(url) {
    const s = String(url || '').trim();
    if (!s || s.startsWith('data:')) return false;
    if (/profile-displayphoto|profile-framedphoto|ghost-person/i.test(s)) return false;
    return /company-logo/i.test(s);
  }

  function pickCompanyLogoUrl(img) {
    if (!img) return null;
    for (const s of imgSrcCandidates(img)) {
      if (isRealCompanyLogoUrl(s)) return s;
    }
    return null;
  }

  function isInConnectionsArea(img, row) {
    if (!img || !row) return false;
    let n = img;
    while (n && n !== row) {
      const aria = String(n.getAttribute?.('aria-label') || '');
      const cls = String(n.className || '');
      if (/ba\u011flant|connect/i.test(aria + ' ' + cls)) return true;
      n = n.parentElement;
    }
    const cells = [...row.querySelectorAll('[role="gridcell"], td')];
    if (cells.length >= 2) {
      const idx = cells.findIndex((c) => c.contains(img));
      if (idx >= Math.max(0, cells.length - 2)) {
        const cell = cells[idx];
        const text = String(cell.innerText || '');
        if (/\+\d+/.test(text) || /ba\u011flant/i.test(text)) return true;
        if (cell.querySelectorAll('img').length > 1) return true;
        for (const s of imgSrcCandidates(img)) {
          if (/profile-displayphoto|profile-framedphoto|ghost-person/i.test(s)) return true;
        }
      }
    }
    return false;
  }

  function findCompanyLogo(a, row) {
    const scopes = [];
    const cell =
      a.closest('[role="gridcell"]') || a.closest('td') || a.closest('li') || null;
    if (cell) scopes.push(cell);
    scopes.push(a);
    const wrap = a.parentElement;
    if (wrap) {
      scopes.push(wrap);
      let sib = wrap.previousElementSibling;
      for (let i = 0; i < 3 && sib; i++, sib = sib.previousElementSibling) scopes.push(sib);
      if (wrap.parentElement) {
        scopes.push(wrap.parentElement);
        let ps = wrap.parentElement.previousElementSibling;
        for (let i = 0; i < 2 && ps; i++, ps = ps.previousElementSibling) scopes.push(ps);
      }
    }

    const seenImg = new Set();
    const tryScope = (scope) => {
      if (!scope) return null;
      const imgs =
        scope.tagName === 'IMG' ? [scope] : [...scope.querySelectorAll('img')];
      for (const img of imgs) {
        if (seenImg.has(img)) continue;
        seenImg.add(img);
        if (row && !row.contains(img)) continue;
        if (isInConnectionsArea(img, row)) continue;
        const url = pickCompanyLogoUrl(img);
        if (url) return { img, url };
      }
      return null;
    };

    for (const scope of scopes) {
      const hit = tryScope(scope);
      if (hit) return hit;
    }

    if (row) {
      for (const img of row.querySelectorAll('img')) {
        if (isInConnectionsArea(img, row)) continue;
        const url = pickCompanyLogoUrl(img);
        if (url) return { img, url };
      }
    }
    return { img: null, url: null };
  }

  function scrubCrossCompanyLogos(apps) {
    const byUrl = new Map();
    for (const a of apps || []) {
      if (!a) continue;
      if (a.companyLogoUrl && !isRealCompanyLogoUrl(a.companyLogoUrl)) {
        a.companyLogoUrl = null;
        continue;
      }
      const u = a.companyLogoUrl;
      if (!u) continue;
      const name = reportCompanyName(a);
      if (!byUrl.has(u)) byUrl.set(u, new Set());
      byUrl.get(u).add(name);
    }
    const bad = new Set();
    for (const [u, names] of byUrl) {
      if (names.size >= 3) bad.add(u);
    }
    if (!bad.size) return;
    for (const a of apps) {
      if (a.companyLogoUrl && bad.has(a.companyLogoUrl)) a.companyLogoUrl = null;
    }
  }

  function resolveGroupLogo(apps) {
    const list = apps || [];
    const counts = new Map();
    for (const a of list) {
      const u = a && a.companyLogoUrl;
      if (!u || !isRealCompanyLogoUrl(u)) continue;
      counts.set(u, (counts.get(u) || 0) + 1);
    }
    if (!counts.size) return null;
    return [...counts.entries()].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))[0][0];
  }

  function pageShowsNoMatches() {
    if (jobLinksOnPage().length > 0) return false;
    const root = getScrapeDoc();
    const text = (root.body && (root.body.innerText || root.body.textContent)) || '';
    return /e\u015fle\u015fme yok|no matches|no matching jobs|no results found/i.test(text);
  }

  function jobLinksOnPage() {
    const seen = new Set();
    const out = [];
    const root = getScrapeDoc();
    for (const a of root.querySelectorAll('a[href*="/jobs/view/"]')) {
      const m = a.href.match(/\/jobs\/view\/(\d+)/);
      if (!m) continue;
      const id = m[1];
      if (seen.has(id)) continue;
      seen.add(id);
      out.push(a);
    }
    return out;
  }

  function jobIdFromHref(href) {
    const m = String(href || '').match(/\/jobs\/view\/(\d+)/);
    return m ? m[1] : null;
  }

  /** Smallest ancestor that contains exactly this job link (no neighbor cards). */
  function findTrackerRow(anchor) {
    if (!anchor) return null;
    const wantId = jobIdFromHref(anchor.href);
    let best = null;
    let el = anchor;
    for (let depth = 0; depth < 12 && el; depth++, el = el.parentElement) {
      if (!el || el === document.documentElement || el === document.body) break;
      const links = el.querySelectorAll ? el.querySelectorAll('a[href*="/jobs/view/"]') : [];
      const ids = new Set();
      for (let i = 0; i < links.length; i++) {
        const id = jobIdFromHref(links[i].href);
        if (id) ids.add(id);
      }
      if (wantId && ids.size > 1) break;
      if (wantId && ids.size === 1 && ids.has(wantId)) {
        best = el;
        if (el.getAttribute && el.getAttribute('role') === 'row') return el;
        if (el.tagName === 'LI') return el;
      } else if (!wantId && ids.size <= 1) {
        best = el;
      }
    }
    if (best) return best;
    return (
      anchor.closest('[role="row"]') ||
      anchor.closest('li') ||
      anchor.parentElement
    );
  }

  /** Status-ish leaf texts from a single row scope only. */
  function collectStatusLeaves(scope) {
    if (!scope) return [];
    const out = [];
    const nodes = scope.querySelectorAll('div,span,p,a,li,button');
    for (let i = 0; i < nodes.length; i++) {
      const el = nodes[i];
      if (el.children && el.children.length > 3) continue;
      const t = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
      if (!t || t.length < 2 || t.length > 180) continue;
      if (
        !/(?:cv|\u00f6zge\u00e7mi\u015f|resume|g\u00f6r\u00fcnt\u00fcle|indirildi|downloaded|g\u00f6ster|ba\u015fvuru\s+g\u00f6nderildi|application\s+(?:sent|viewed)|viewed)/i.test(
          t
        )
      ) {
        continue;
      }
      if (!out.includes(t)) out.push(t);
    }
    return out;
  }

  function parseDomCard(a) {
    const jobId = jobIdFromHref(a.href);
    const jobUrl = jobId ? `https://www.linkedin.com/jobs/view/${jobId}/` : a.href;
    const row = findTrackerRow(a);

    // Prefer this row's text only — never a parent that spans multiple job cards.
    let blob = '';
    if (row) {
      blob = canonicalText(row.innerText).replace(/\s+/g, ' ').trim();
    }
    if (!blob) {
      blob = canonicalText(a.innerText).replace(/\s+/g, ' ').trim();
    }

    const statusLeaves = collectStatusLeaves(row || a);
    // Include full row blob so "Başvuru görüntülendi" under the applied line is seen.
    const rawStatus =
      statusLeaves.length > 0
        ? statusLeaves.join(' \u00b7 ')
        : blob.slice(0, 500) || null;
    const statusHay = [rawStatus, blob].filter(Boolean).join(' \u00b7 ');

    const signals =
      globalThis.BasvuruTrackerParse && globalThis.BasvuruTrackerParse.parseTrackerRowText
        ? globalThis.BasvuruTrackerParse.parseTrackerRowText(statusHay)
        : null;

    // SDUI: title / "company \u00b7 location" / applied / posted are separate leaf texts
    const leafRoot = row || a;
    const leaves = [...leafRoot.querySelectorAll('div,span,p')]
      .map((el) => canonicalText(el.innerText).replace(/\s+/g, ' ').trim())
      .filter(Boolean);
    const uniqLeaves = [];
    for (const t of leaves) {
      if (!uniqLeaves.includes(t) && t.length < 220) uniqLeaves.push(t);
    }

    let jobTitle =
      uniqLeaves.find(
        (t) =>
          !hasCompanySep(t) &&
          !isMetaLeaf(t) &&
          t.length > 2
      ) || null;
    if (jobTitle && globalThis.BasvuruStatus) jobTitle = globalThis.BasvuruStatus.cleanJobTitle(jobTitle);

    // Prefer a separator line that does not start with the job title (parent nodes often mash both).
    const sepLines = uniqLeaves.filter((t) => hasCompanySep(t) && !isMetaLeaf(t));
    let companyLine =
      (jobTitle && sepLines.find((t) => !t.startsWith(jobTitle) && !t.startsWith(jobTitle.replace(/\s+/g, '')))) ||
      (jobTitle && sepLines.find((t) => !t.includes(jobTitle))) ||
      [...sepLines].sort((x, y) => x.length - y.length)[0] ||
      null;

    let company = null;
    let locationRaw = null;
    if (companyLine) {
      const parts = companyLine.split(COMPANY_SEP_RE);
      company = (parts[0] || '').trim() || null;
      locationRaw = (parts.slice(1).join(' \u00b7 ') || '').trim() || null;
    }

    // Company and location as separate leaves (no middot line): take them in order after the title.
    if (!companyLine) {
      const P = globalThis.BasvuruTrackerParse;
      const titleIdx = jobTitle ? uniqLeaves.indexOf(jobTitle) : -1;
      const after = uniqLeaves
        .slice(titleIdx + 1)
        .filter(
          (t) =>
            t !== jobTitle &&
            !(jobTitle && t.includes(jobTitle)) &&
            !isMetaLeaf(t) &&
            !/^(?:Yan\u0131t ald\u0131n\u0131z m\u0131\??|Not ekle|\+\s*Not ekle|\+\d+)$/i.test(t) &&
            t.length <= 100
        );
      for (const t of after) {
        if (P && P.isLocationLike && P.isLocationLike(t)) {
          if (!locationRaw) locationRaw = t;
        } else if (!company) {
          company = t;
        }
        if (company && locationRaw) break;
      }
    }

    const appliedLeaf = uniqLeaves.find((t) => /\u00f6nce\s+ba\u015fvurdu/i.test(t));
    const appliedM =
      (appliedLeaf &&
        appliedLeaf.match(/(\d+\s+(?:dakika|saat|g\u00fcn|hafta|ay|y\u0131l)\s+\u00f6nce(?:\s+ba\u015fvurdu)?)/i)) ||
      blob.match(/(\d+\s+(?:dakika|saat|g\u00fcn|hafta|ay|y\u0131l)\s+\u00f6nce(?:\s+ba\u015fvurdu)?)/i);

    let appliedAt = signals && signals.appliedAt ? signals.appliedAt : null;
    if (!signals && appliedM) appliedAt = appliedM[1].replace(/\s+/g, ' ').trim();

    let publishedAt = signals ? signals.publishedAt : null;
    let postingStatus = signals ? signals.postingStatus : null;
    let applicationViewed = signals
      ? signals.applicationViewed
      : detectApplicationViewed(statusHay);
    let cvDownloaded = signals ? signals.cvDownloaded : detectCvDownloaded(statusHay);
    const closed = signals
      ? signals.closed
      : blob.includes(CLOSED_PHRASE) || /no longer (accepting|taking) applications/i.test(blob);

    if (!postingStatus) {
      if (closed) postingStatus = CLOSED_PHRASE;
      else if (publishedAt) postingStatus = publishedAt;
    }

    if (!jobTitle) {
      const head = appliedM ? blob.slice(0, appliedM.index).trim() : blob;
      jobTitle = head.split(COMPANY_SEP_RE)[0] || head || null;
      if (jobTitle && isMetaLeaf(jobTitle)) jobTitle = null;
      if (
        jobTitle &&
        globalThis.BasvuruTrackerParse &&
        globalThis.BasvuruTrackerParse.isLocationLike &&
        globalThis.BasvuruTrackerParse.isLocationLike(jobTitle)
      ) {
        jobTitle = null;
      }
    }

    company = stripTitlePrefixFromCompany(jobTitle, company);

    const foundLogo = findCompanyLogo(a, row);
    const logo = foundLogo.img;
    const companyLogoUrl = foundLogo.url;
    const logoCompany = companyFromLogo(logo);
    let ariaCompany = null;
    let companySlug = null;
    if (row) {
      const coHref = row.querySelector('a[href*="/company/"], a[href*="/showcase/"]');
      const slugM = coHref && String(coHref.getAttribute('href') || '').match(/\/(?:company|showcase)\/([^/?#]+)/i);
      if (slugM) {
        try {
          companySlug = decodeURIComponent(slugM[1]).toLowerCase();
        } catch (_) {
          companySlug = slugM[1].toLowerCase();
        }
      }
      const coLink =
        row.querySelector('a[href*="/company/"]') ||
        row.querySelector('[aria-label*="logo" i], img[alt]');
      if (coLink) {
        ariaCompany =
          (coLink.getAttribute && coLink.getAttribute('aria-label')) ||
          (coLink.alt || '') ||
          null;
        if (ariaCompany) ariaCompany = String(ariaCompany).replace(/\s+logo$/i, '').trim();
      }
    }

    let location = null;
    let workType = null;
    const parsedLoc = parseWorkTypeAndLocation(locationRaw);
    location = parsedLoc.location;
    workType = parsedLoc.workType;

    if (globalThis.BasvuruTrackerParse && globalThis.BasvuruTrackerParse.resolveCompanyAndLocation) {
      const resolved = globalThis.BasvuruTrackerParse.resolveCompanyAndLocation({
        company: company,
        location: location,
        workType: workType,
        logoCompany: logoCompany,
        ariaCompany: ariaCompany,
      });
      company = resolved.company;
      location = resolved.location;
      workType = resolved.workType || workType;
    } else {
      if (!company && logoCompany) company = logoCompany;
      else if (
        company &&
        logoCompany &&
        jobTitle &&
        company.toLowerCase().includes(jobTitle.toLowerCase()) &&
        !logoCompany.toLowerCase().includes(jobTitle.toLowerCase())
      ) {
        company = logoCompany;
      }
    }

    let response = 'unknown';
    if (row) {
      const pressed = row.querySelector('button[aria-pressed="true"]');
      if (pressed) {
        const t = (pressed.textContent || '').trim().toLowerCase();
        if (t === 'evet' || t === 'yes') response = 'yes';
        if (t === 'no' || t === 'hay\u0131r') response = 'no';
      }
    }

    const mapped = {
      jobTitle,
      company,
      location,
      workType,
      appliedAt,
      postingStatus,
      publishedAt,
      response,
      applicationViewed,
      cvDownloaded,
      rawStatus,
      companyLogoUrl,
      companySlug,
      jobUrl,
      jobId,
    };
    if (globalThis.BasvuruStatus) {
      return globalThis.BasvuruStatus.enrichApplication(mapped);
    }
    mapped.repostedWithoutView = false;
    return mapped;
  }

  function buttonLabelParts(b) {
    const aria = (b.getAttribute('aria-label') || '').trim();
    const text = (b.textContent || '').replace(/\s+/g, ' ').trim();
    return { aria, text, label: aria || text };
  }

  function isControlDisabled(b) {
    if (!b) return true;
    return (
      !!b.disabled ||
      b.getAttribute('aria-disabled') === 'true' ||
      b.getAttribute('disabled') != null
    );
  }

  /**
   * Only list-level controls may be clicked. A button inside a job row opens the
   * "Aşamayı değiştir / Arşivle / Sil" menu, so rows, menus and page chrome are off limits.
   */
  function isClickableListControl(el) {
    if (!el || !el.closest) return false;
    if (getScrapeDoc().querySelector('main') && !el.closest('main')) return false;
    if (el.closest('#' + PANEL_ID + ', [role="menu"], [role="dialog"], [popover]')) return false;
    if (el.closest('[role="row"], tr, li[data-job-id], a[href*="/jobs/view/"]')) return false;
    if (el.getAttribute('aria-haspopup') || el.getAttribute('aria-expanded') != null) return false;
    // Nearest ancestor holding any job link: one job = still inside that job's row.
    for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) {
      const ids = new Set();
      n.querySelectorAll('a[href*="/jobs/view/"]').forEach((a) => ids.add(jobIdFromHref(a.href)));
      if (ids.size > 1) return true;
      if (ids.size === 1) return jobLinksOnPage().length === 1 && !!el.closest('nav, [class*="pagination" i], [data-testid*="pagination" i]');
    }
    return true;
  }

  /**
   * The page buttons come after the last job row. The "\u2190" next to the page title is also
   * labelled "Geri" but leaves the tracker, so anything above the list is not pagination.
   */
  function isBelowList(el) {
    const last = jobLinksOnPage().slice(-1)[0];
    return !!last && !!(last.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING);
  }

  /** All clickable pagination-like controls (button, a, [role=button]). */
  function collectPaginationControls() {
    const P = globalThis.BasvuruTrackerPaginate;
    const root = getScrapeDoc();
    const nodes = [
      ...root.querySelectorAll('button'),
      ...root.querySelectorAll('a'),
      ...root.querySelectorAll('[role="button"]'),
    ];
    const seen = new Set();
    const out = [];
    for (let i = 0; i < nodes.length; i++) {
      const el = nodes[i];
      if (seen.has(el)) continue;
      seen.add(el);
      const { aria, text, label } = buttonLabelParts(el);
      if (!P || !P.isPaginationCandidate(aria, text, el.getAttribute('data-testid'))) continue;
      if (!isBelowList(el) || !isClickableListControl(el)) continue;
      out.push({
        el: el,
        label: label,
        text: text,
        aria: aria,
        testId: el.getAttribute('data-testid') || '',
        disabled: isControlDisabled(el),
        ariaDisabled: el.getAttribute('aria-disabled'),
      });
    }
    return out;
  }

  function findPrevPageButton(includeDisabled) {
    const P = globalThis.BasvuruTrackerPaginate;
    return (
      collectPaginationControls().find(
        (c) => (includeDisabled || !c.disabled) && P.isPrevLabel(c.label, c.text)
      ) || null
    );
  }

  function findPageNumberButton(n) {
    const P = globalThis.BasvuruTrackerPaginate;
    const controls = collectPaginationControls();
    for (let i = 0; i < controls.length; i++) {
      const c = controls[i];
      if (c.disabled) continue;
      if (P && P.isPageNumberLabel(c.label, c.text, n)) return c.el;
      if (!P && String((c.text || '').trim()) === String(n)) return c.el;
    }
    return null;
  }

  function scrollParentOf(el) {
    for (let n = el && el.parentElement; n && n !== document.body; n = n.parentElement) {
      if (n.scrollHeight > n.clientHeight + 40 && /auto|scroll/.test(getComputedStyle(n).overflowY)) return n;
    }
    return null;
  }

  /**
   * Scroll the job list (or window) to the bottom so LinkedIn mounts pagination / load-more.
   */
  async function scrollListToBottom() {
    // Last row first, containers after: the page buttons mount only at the very bottom,
    // and scrolling back to the row would leave that position.
    const lastLink = jobLinksOnPage().slice(-1)[0];
    if (lastLink) lastLink.scrollIntoView({ block: 'end', inline: 'nearest' });
    for (const el of getListRoots()) el.scrollTo({ top: el.scrollHeight, behavior: 'auto' });
    window.scrollTo(0, document.body.scrollHeight);
    await sleep(40);
  }

  /**
   * Resolve next pagination action. The page buttons mount late, so scroll and retry;
   * a "load more" button counts only once the page buttons had time to appear.
   * Returns { el, type } or null.
   */
  async function resolveNextPagination(opts) {
    const P = globalThis.BasvuruTrackerPaginate;
    const attempts = (opts && opts.attempts) || 4;
    for (let attempt = 0; attempt < attempts; attempt++) {
      await scrollListToBottom();
      const start = Date.now();
      let last = null;
      while (Date.now() - start < 1300) {
        const action = P.pickPaginationAction(collectPaginationControls(), {
          currentPage: getActivePageNumber(),
          allowLoadMore: attempt >= Math.min(2, attempts - 1),
        });
        if (action) {
          // Two equal reads in a row: the buttons of the previous page are gone.
          const key = action.type + '|' + action.page + '|' + getActivePageNumber();
          if (key === last) return { el: action.control.el, type: action.type, page: action.page };
          last = key;
          await sleep(40);
          continue;
        }
        last = null;
        // Last page: the buttons are there and "next" is disabled. No point in waiting.
        if (Date.now() - start > 400 && nextIsDisabled()) return null;
        await waitForDom(150);
      }
    }
    return null;
  }

  function nextIsDisabled() {
    const P = globalThis.BasvuruTrackerPaginate;
    return collectPaginationControls().some((c) => c.disabled && P.isNextLabel(c.label, c.text));
  }

  /** Labels of list-level buttons, shown when no page button was recognised. */
  function describeListControls() {
    const out = [];
    for (const el of getScrapeDoc().querySelectorAll('main button, main [role="button"]')) {
      if (!isBelowList(el) || !isClickableListControl(el)) continue;
      const { label } = buttonLabelParts(el);
      const t = (label || el.getAttribute('data-testid') || '?').slice(0, 24);
      if (!out.includes(t)) out.push(t);
    }
    return out.slice(-8).join(' | ');
  }

  /**
   * Infinite-scroll / virtualized list: scroll until job link count stops growing.
   * Returns number of new unique rows added into `all`/`seen`.
   */
  async function growByScrolling(all, seen, onItem, page, onStatus) {
    let stagnantScrolls = 0;
    let addedTotal = 0;
    for (let i = 0; i < 8; i++) {
      throwIfScanAborted();
      const beforeCount = jobLinksOnPage().length;
      const beforeSig = listSignature();
      await scrollListToBottom();
      await sleep(700);
      const afterCount = jobLinksOnPage().length;
      const afterSig = listSignature();
      if (afterCount <= beforeCount && afterSig === beforeSig) {
        stagnantScrolls += 1;
        if (stagnantScrolls >= 3) break;
        continue;
      }
      stagnantScrolls = 0;
      const links = jobLinksOnPage();
      let added = 0;
      for (const a of links) {
        let row;
        try {
          row = parseDomCard(a);
        } catch (_) {
          continue;
        }
        if (!row.jobTitle && !row.jobId) continue;
        const key = rowDedupeKey(row);
        if (seen.has(key)) continue;
        seen.add(key);
        all.push(row);
        added += 1;
        addedTotal += 1;
        if (onItem) onItem(row, { page, count: all.length });
      }
      if (onStatus) {
        onStatus(page + '. sayfa taran\u0131yor \u00b7 ' + all.length + ' ba\u015fvuru', {
          page,
          count: all.length,
          pct: progressPctForPage(page, all.length, null),
        });
      }
      if (added === 0 && afterCount <= beforeCount) {
        stagnantScrolls += 1;
        if (stagnantScrolls >= 3) break;
      }
    }
    return addedTotal;
  }

  function isPageButtonCurrent(b) {
    if (!b) return false;
    return (
      /^(?:page|true)$/.test(b.getAttribute('aria-current') || '') ||
      b.getAttribute('aria-pressed') === 'true' ||
      b.getAttribute('aria-selected') === 'true' ||
      (b.className && /active|selected|current/i.test(String(b.className)))
    );
  }

  function pageNumberFromEl(el) {
    if (!el) return null;
    const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
    if (/^\d+$/.test(text)) {
      const n = parseInt(text, 10);
      return Number.isFinite(n) && n >= 1 ? n : null;
    }
    const aria = (el.getAttribute('aria-label') || '').trim();
    const m = aria.match(/(?:sayfa|page)\s*(\d+)/i);
    if (m) {
      const n = parseInt(m[1], 10);
      return Number.isFinite(n) && n >= 1 ? n : null;
    }
    return null;
  }

  function getActivePageNumber() {
    const pages = collectPaginationControls().filter((c) => pageNumberFromEl(c.el) != null);
    const marked = pages.find((c) => isPageButtonCurrent(c.el));
    if (marked) return pageNumberFromEl(marked.el);
    // No state attribute: the current page is the only number with its own background.
    if (pages.length < 3) return null;
    const bg = pages.map((c) => getComputedStyle(c.el).backgroundColor);
    const odd = pages.filter((_, i) => bg.filter((x) => x === bg[i]).length === 1);
    return odd.length === 1 ? pageNumberFromEl(odd[0].el) : null;
  }

  function firstJobHref() {
    const links = jobLinksOnPage();
    return links[0] && links[0].href;
  }

  /** List fingerprint: the job ids. Empty while LinkedIn shows grey placeholders. */
  function listSignature() {
    return jobLinksOnPage()
      .map((a) => jobIdFromHref(a.href))
      .join(',');
  }

  function progressPctForPage(page, collected, totalExpected) {
    if (totalExpected && totalExpected > 0 && collected != null) {
      return Math.min(92, Math.round(8 + 84 * (Number(collected) / totalExpected)));
    }
    const p = Math.max(0, Number(page) || 0);
    return Math.min(92, Math.round(8 + 84 * (1 - Math.exp(-p / 12))));
  }

  function hydrateApi() {
    return globalThis.BasvuruTrackerHydrate || null;
  }

  /** Tracker chip: "Başvuruldu · 683" / "Applied · N". */
  function readAppliedTrackerCount() {
    const H = hydrateApi();
    const root = getScrapeDoc();
    const nodes = root.querySelectorAll('[role="radio"], button, a, span, div, label');
    let best = null;
    for (let i = 0; i < nodes.length; i++) {
      const t = (nodes[i].textContent || '').replace(/\s+/g, ' ').trim();
      if (t.length > 40) continue;
      if (!/Ba\u015fvuruldu|Applied/i.test(t)) continue;
      const n = H
        ? H.parseAppliedCountFromChipText(t)
        : (function () {
            const m = t.match(/(?:Ba\u015fvuruldu|Applied)\s*[·•.\-]?\s*(\d+)/i);
            return m ? parseInt(m[1], 10) : null;
          })();
      if (n != null && n > 0 && (best == null || n > best)) best = n;
    }
    return best;
  }

  function getListRoots() {
    const root = getScrapeDoc();
    return [
      root.querySelector('.scaffold-layout__list'),
      root.querySelector('.jobs-search-results-list'),
      root.querySelector('main, [role="main"]'),
      scrollParentOf(jobLinksOnPage()[0]),
      root.querySelector('.jobs-tracker'),
      root.scrollingElement || root.documentElement,
    ].filter(Boolean);
  }

  async function scrollListToTop() {
    const roots = getListRoots();
    for (let i = 0; i < roots.length; i++) {
      const el = roots[i];
      try {
        if (typeof el.scrollTo === 'function') el.scrollTo({ top: 0, behavior: 'auto' });
        else el.scrollTop = 0;
      } catch (_) {
        try {
          el.scrollTop = 0;
        } catch (_) {}
      }
    }
    try {
      window.scrollTo(0, 0);
    } catch (_) {}
    const first = jobLinksOnPage()[0];
    if (first && typeof first.scrollIntoView === 'function') {
      try {
        first.scrollIntoView({ block: 'start', inline: 'nearest' });
      } catch (_) {}
    }
    await sleep(200);
  }

  async function scrollListByStep(fraction) {
    const frac = fraction != null ? fraction : 0.55;
    const roots = getListRoots();
    for (let i = 0; i < roots.length; i++) {
      const el = roots[i];
      try {
        const h = el.clientHeight || 400;
        const next = (el.scrollTop || 0) + h * frac;
        if (typeof el.scrollTo === 'function') el.scrollTo({ top: next, behavior: 'auto' });
        else el.scrollTop = next;
      } catch (_) {}
    }
    try {
      window.scrollBy(0, Math.round((window.innerHeight || 600) * frac));
    } catch (_) {}
    await sleep(150);
  }

  function describeRowEl(el) {
    if (!el) {
      return { looksLikeRow: false, hasJobLink: false, hasJobTitleText: false };
    }
    const className = String(el.className || (el.getAttribute && el.getAttribute('class')) || '');
    const link = el.querySelector && el.querySelector('a[href*="/jobs/view/"]');
    const hasJobLink = !!link;
    let hasJobTitleText = false;
    if (link) {
      const t = (link.textContent || '').replace(/\s+/g, ' ').trim();
      hasJobTitleText = t.length >= 2 && !/^https?:/i.test(t);
    }
    let skeletonChild = false;
    let emptyGrey = false;
    try {
      if (el.querySelector) {
        skeletonChild = !!el.querySelector(
          '[class*="skeleton"], [class*="ghost"], [class*="shimmer"], [class*="placeholder"], .artdeco-loader'
        );
        const blanks = el.querySelectorAll
          ? el.querySelectorAll('[class*="skeleton"], [class*="ghost"], [class*="placeholder"]')
          : [];
        emptyGrey = blanks.length >= 2 && !hasJobTitleText;
      }
    } catch (_) {}
    return {
      className: className,
      hasJobLink: hasJobLink,
      hasJobTitleText: hasJobTitleText,
      looksLikeRow: true,
      skeletonChild: skeletonChild,
      emptyGrey: emptyGrey,
    };
  }

  function collectCandidateRows() {
    const root = getScrapeDoc();
    const main =
      root.querySelector('.scaffold-layout__list') ||
      root.querySelector('[role="main"]') ||
      root.querySelector('.jobs-tracker') ||
      root.body ||
      root;
    const seen = new Set();
    const out = [];
    const push = (el) => {
      if (!el || seen.has(el)) return;
      // Prefer outermost list items — skip nested skeleton chips inside a row
      for (let i = 0; i < out.length; i++) {
        if (out[i].contains && out[i].contains(el)) return;
        if (el.contains && el.contains(out[i])) {
          seen.delete(out[i]);
          out.splice(i, 1);
          i -= 1;
        }
      }
      seen.add(el);
      out.push(el);
    };

    const primary = [
      '[role="row"]',
      'li.scaffold-layout__list-item',
      'li.jobs-search-results__list-item',
      'ul.scaffold-layout__list > li',
      '[data-job-id]',
    ];
    for (let s = 0; s < primary.length; s++) {
      let nodes = [];
      try {
        nodes = main.querySelectorAll(primary[s]);
      } catch (_) {
        nodes = [];
      }
      for (let i = 0; i < nodes.length; i++) push(nodes[i]);
    }

    const links = jobLinksOnPage();
    for (let i = 0; i < links.length; i++) {
      const row = findTrackerRow(links[i]);
      if (row) push(row);
    }

    // Fallback: skeleton-looking blocks only if we barely found rows
    if (out.length < 3) {
      let sk = [];
      try {
        sk = main.querySelectorAll(
          '[class*="jobs-skeleton"], [class*="skeleton-entity"], [class*="artdeco-ghost"]'
        );
      } catch (_) {
        sk = [];
      }
      for (let i = 0; i < sk.length && out.length < 12; i++) {
        const el = sk[i];
        // Climb to a plausible row container
        let row = el;
        for (let d = 0; d < 6 && row; d++, row = row.parentElement) {
          if (row.getAttribute && row.getAttribute('role') === 'row') break;
          if (row.tagName === 'LI') break;
        }
        if (row) push(row);
      }
    }
    return out;
  }

  function countSkeletonRows() {
    const H = hydrateApi();
    const rows = collectCandidateRows();
    let n = 0;
    for (let i = 0; i < rows.length; i++) {
      const d = describeRowEl(rows[i]);
      if (H ? H.isSkeletonRowDescriptor(d) : d.hasJobLink === false || d.skeletonChild) n += 1;
    }
    return n;
  }

  function harvestLinksIntoMap(pageMap, pageIndex) {
    const H = hydrateApi();
    const P = globalThis.BasvuruTrackerParse;
    const links = jobLinksOnPage();
    let added = 0;
    for (let i = 0; i < links.length; i++) {
      let row;
      try {
        row = parseDomCard(links[i]);
      } catch (_) {
        continue;
      }
      if (!row || (!row.jobTitle && !row.jobId)) continue;
      if (pageIndex != null) row._pageIndex = pageIndex;
      const before = H ? H.hydratedCount(pageMap) : Object.keys(pageMap).length;
      if (H) H.mergeHydratedRow(pageMap, row);
      else {
        const key = row.jobId ? 'id:' + row.jobId : 'url:' + row.jobUrl;
        pageMap[key] = Object.assign({}, pageMap[key] || {}, row);
      }
      const after = H ? H.hydratedCount(pageMap) : Object.keys(pageMap).length;
      if (after > before) added += 1;
    }

    // Rows without job links (deleted postings): keep with synthetic key
    const candidates = collectCandidateRows();
    for (let i = 0; i < candidates.length; i++) {
      const el = candidates[i];
      const d = describeRowEl(el);
      if (d.hasJobLink) continue;
      if (H && H.isSkeletonRowDescriptor(d)) continue;
      if (!H && (d.skeletonChild || !d.looksLikeRow)) continue;
      const text = canonicalText(el.innerText || el.textContent).replace(/\s+/g, ' ').trim();
      if (!text || text.length < 12) continue;
      const signals = P && P.parseTrackerRowText ? P.parseTrackerRowText(text) : null;
      const leaves = text
        .split(/(?=\d+\s+(?:dakika|saat|g\u00fcn|hafta|ay|y\u0131l)\s+\u00f6nce)/i)[0]
        .split(COMPANY_SEP_RE);
      let jobTitle = (leaves[0] || '').trim() || null;
      let company = leaves.length > 1 ? (leaves[1] || '').trim() : null;
      let location = leaves.length > 2 ? leaves.slice(2).join(' \u00b7 ').trim() : null;
      if (jobTitle && isMetaLeaf(jobTitle)) continue;
      if (P && P.isLocationLike && P.isLocationLike(jobTitle)) continue;
      const logo = el.querySelector && el.querySelector('img[alt]');
      const logoCompany = companyFromLogo(logo);
      if (P && P.resolveCompanyAndLocation) {
        const r = P.resolveCompanyAndLocation({
          company: company,
          location: location,
          logoCompany: logoCompany,
        });
        company = r.company;
        location = r.location;
      }
      const orphan = {
        jobTitle: jobTitle,
        company: company,
        location: location,
        workType: null,
        appliedAt: signals && signals.appliedAt,
        postingStatus: signals && signals.postingStatus,
        publishedAt: signals && signals.publishedAt,
        response: 'unknown',
        applicationViewed: !!(signals && signals.applicationViewed),
        cvDownloaded: !!(signals && signals.cvDownloaded),
        rawStatus: text.slice(0, 400),
        companyLogoUrl: pickCompanyLogoUrl(logo),
        jobUrl: null,
        jobId: null,
        _pageIndex: pageIndex != null ? pageIndex : null,
        _orphan: true,
      };
      if (!orphan.jobTitle && !orphan.company) continue;
      if (globalThis.BasvuruStatus && globalThis.BasvuruStatus.enrichApplication) {
        Object.assign(orphan, globalThis.BasvuruStatus.enrichApplication(orphan));
      }
      const before = H ? H.hydratedCount(pageMap) : Object.keys(pageMap).length;
      if (H) H.mergeHydratedRow(pageMap, orphan);
      else {
        const key =
          (P && P.rowDedupeKey ? P.rowDedupeKey(orphan) : null) ||
          'syn:' + orphan.company + '|' + orphan.jobTitle + '|' + (orphan.appliedAt || '');
        pageMap[key] = Object.assign({}, pageMap[key] || {}, orphan);
      }
      const after = H ? H.hydratedCount(pageMap) : Object.keys(pageMap).length;
      if (after > before) added += 1;
    }
    return added;
  }

  /**
   * Wait until list signature differs from previous page and some real rows exist.
   */
  async function waitForPageHydrationStart(beforeSig, opts) {
    const timeout = (opts && opts.timeoutMs) || 12000;
    const start = Date.now();
    let sawChange = !beforeSig;
    while (Date.now() - start < timeout) {
      if (pageShowsNoMatches()) return 'empty';
      const sig = listSignature();
      const links = jobLinksOnPage().length;
      const skel = countSkeletonRows();
      if (beforeSig && sig && sig !== beforeSig) sawChange = true;
      if (!beforeSig && (links > 0 || skel > 0)) sawChange = true;
      if (sawChange && (links >= 1 || skel >= 1)) {
        // Prefer leaving once at least one real job link appeared
        if (links >= 1) return true;
        // Or skeletons present (page mounted) — hydrate loop will scroll them in
        if (skel >= 3 && Date.now() - start > 800) return true;
      }
      await waitForDom(280);
    }
    return jobLinksOnPage().length > 0 || countSkeletonRows() > 0;
  }

  /**
   * Incrementally scroll the list so lazy rows hydrate; merge into a per-page map.
   * Calls onRow for each newly hydrated row so the caller can commit immediately.
   */
  async function hydrateCurrentPage(opts) {
    const H = hydrateApi();
    const expected = (opts && opts.expected) != null ? opts.expected : 10;
    const isLastPage = !!(opts && opts.isLastPage);
    const timeoutMs = (opts && opts.timeoutMs) || 8000;
    const onProgress = opts && opts.onProgress;
    const onRow = opts && opts.onRow;
    const pageIndex = opts && opts.pageIndex != null ? opts.pageIndex : null;
    const pageMap = Object.create(null);
    const emitted = Object.create(null);
    const start = Date.now();
    let stableTicks = 0;
    let lastCount = 0;
    let skeletonsRemaining = countSkeletonRows();

    function emitNewRows() {
      if (!onRow) return;
      const rows = H ? H.hydratedRows(pageMap) : Object.keys(pageMap).map((k) => pageMap[k]);
      for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        const key = rowDedupeKey(row);
        if (!key || emitted[key]) continue;
        emitted[key] = true;
        try {
          onRow(row);
        } catch (_) {}
      }
    }

    // Fast path: every row is already complete (dates included) in two reads in a row.
    let ready = 0;
    for (let i = 0; i < 6 && ready < 2; i++) {
      const map = Object.create(null);
      harvestLinksIntoMap(map, pageIndex);
      const rows = H ? H.hydratedRows(map) : [];
      const full = rows.length >= expected && !countSkeletonRows() && rows.every((r) => r.appliedAt && r.company);
      ready = full ? ready + 1 : 0;
      if (ready < 2) await (full ? sleep(40) : waitForDom(60));
      else Object.assign(pageMap, map);
    }
    if (ready < 2) await scrollListToTop();

    while (Date.now() - start < timeoutMs) {
      throwIfScanAborted();
      const emptyState = pageShowsNoMatches();
      harvestLinksIntoMap(pageMap, pageIndex);
      emitNewRows();
      skeletonsRemaining = countSkeletonRows();
      const hydrated = H ? H.hydratedCount(pageMap) : Object.keys(pageMap).length;
      if (emptyState && hydrated === 0) {
        return {
          rows: [],
          got: 0,
          expected: expected,
          skeletonsRemaining: 0,
          emptyState: true,
          pageMap: pageMap,
        };
      }

      if (hydrated === lastCount) stableTicks += 1;
      else {
        stableTicks = 0;
        lastCount = hydrated;
      }

      if (onProgress) onProgress(hydrated, skeletonsRemaining);

      const done = H
        ? H.isHydrationComplete({
            hydrated: hydrated,
            expected: expected,
            skeletonsRemaining: skeletonsRemaining,
            stableTicks: stableTicks,
            maxStableTicks: 3,
            isLastPage: isLastPage,
            noNextControl: !!(opts && opts.noNextControl),
            emptyState: emptyState,
          })
        : hydrated >= expected;

      if (done) break;

      const rows = collectCandidateRows().slice(0, 16);
      for (let i = 0; i < rows.length; i++) {
        if (Date.now() - start >= timeoutMs) break;
        const el = rows[i];
        try {
          if (el && typeof el.scrollIntoView === 'function') {
            el.scrollIntoView({ block: 'center', inline: 'nearest' });
          }
        } catch (_) {}
        await waitForDom(70);
        harvestLinksIntoMap(pageMap, pageIndex);
        emitNewRows();
        const hNow = H ? H.hydratedCount(pageMap) : Object.keys(pageMap).length;
        if (onProgress) onProgress(hNow, countSkeletonRows());
        if (hNow >= expected) break;
      }

      const hAfter = H ? H.hydratedCount(pageMap) : Object.keys(pageMap).length;
      if (hAfter >= expected) break;

      await scrollListByStep(0.5);
      await sleep(120);
      harvestLinksIntoMap(pageMap, pageIndex);
      emitNewRows();
    }

    harvestLinksIntoMap(pageMap, pageIndex);
    emitNewRows();
    const midRows = collectCandidateRows().slice(0, 10);
    for (let i = 0; i < midRows.length; i++) {
      const hNow = H ? H.hydratedCount(pageMap) : Object.keys(pageMap).length;
      if (hNow >= expected) break;
      try {
        midRows[i].scrollIntoView({ block: 'center', inline: 'nearest' });
      } catch (_) {}
      await sleep(40);
      harvestLinksIntoMap(pageMap, pageIndex);
      emitNewRows();
    }

    skeletonsRemaining = countSkeletonRows();
    const rowsOut = H ? H.hydratedRows(pageMap) : Object.keys(pageMap).map((k) => pageMap[k]);
    emitNewRows();
    return {
      rows: rowsOut,
      got: rowsOut.length,
      expected: expected,
      skeletonsRemaining: skeletonsRemaining,
      pageMap: pageMap,
    };
  }

  function formatCountLabel(collected, totalExpected) {
    const H = hydrateApi();
    if (H) return H.formatScanProgress(collected, totalExpected);
    if (totalExpected) return collected + ' / ' + totalExpected;
    return String(collected);
  }

  async function yieldUi() {
    await new Promise((r) => {
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => setTimeout(r, 0));
      } else {
        setTimeout(r, 0);
      }
    });
    throwIfScanAborted();
  }

  async function waitForRows(timeoutMs) {
    const limit = timeoutMs || 15000;
    const start = Date.now();
    while (Date.now() - start < limit) {
      if (jobLinksOnPage().length > 0 || countSkeletonRows() > 0) return true;
      await sleep(400);
    }
    return jobLinksOnPage().length > 0 || countSkeletonRows() > 0;
  }

  /** Wait for list/page change using full job-id signature + optional page number. */
  async function waitForListChange(beforeSig, opts) {
    const expectPage = opts && opts.expectPage != null ? opts.expectPage : null;
    const start = Date.now();
    while (Date.now() - start < 6750) {
      const sig = listSignature();
      const active = getActivePageNumber();
      if (beforeSig && sig && sig !== beforeSig) return true;
      if (expectPage != null && active === expectPage) return true;
      await waitForDom(150);
    }
    return false;
  }

  function rowDedupeKey(row) {
    if (globalThis.BasvuruTrackerParse && globalThis.BasvuruTrackerParse.rowDedupeKey) {
      return globalThis.BasvuruTrackerParse.rowDedupeKey(row);
    }
    if (row && row.jobId) return 'id:' + String(row.jobId);
    if (row && row.jobUrl) return 'url:' + String(row.jobUrl);
    return 'keep:' + Math.random();
  }

  function ensureAppliedTab() {
    const radios = [...getScrapeDoc().querySelectorAll('[role="radio"], button, a')];
    // English needs the exact chip text: rows also start with "Applied 2w ago".
    const tab = radios.find((el) =>
      /^(?:Ba\u015fvuruldu|Applied(?:\s*[\u00b7\u2022:(\-]?\s*\d[\d.,]*\)?)?$)/i.test((el.textContent || '').trim())
    );
    if (tab && tab.getAttribute('aria-checked') !== 'true' && !tab.checked) {
      tab.click();
      return true;
    }
    return false;
  }
  function rangeMeta(rangeId) {
    return RANGE_OPTS.find((r) => r.id === rangeId) || RANGE_OPTS.find((r) => r.id === '1y');
  }

  function cutoffForRange(rangeId, now) {
    const opt = rangeMeta(rangeId);
    if (!opt || opt.months == null) return null;
    const d = new Date(now.getTime());
    d.setMonth(d.getMonth() - opt.months);
    return ymd(d);
  }

  function isWithinCutoff(appliedAt, cutoff, now) {
    const P = globalThis.BasvuruTrackerParse;
    if (P && P.isWithinCutoff) return P.isWithinCutoff(appliedAt, cutoff, now);
    if (!cutoff) return true;
    const d = parseRelativeToDate(appliedAt, now);
    if (!d) return true;
    return ymd(d) >= cutoff;
  }

  function pageAgeStopDecision(pageRows, cutoff, now) {
    const P = globalThis.BasvuruTrackerParse;
    if (P && P.pageAgeStopDecision) return P.pageAgeStopDecision(pageRows, cutoff, now);
    return { stop: false, reason: null, inRangeRows: pageRows || [] };
  }

  /**
   * Go back to page 1: one click on "1", otherwise "Geri" step by step.
   * Page 1 has no enabled "Geri". Clicking "1" there only reloads the list, so never repeat it.
   * @returns {Promise<boolean>} false when the list is still on a later page
   */
  async function goToFirstPage() {
    for (let step = 0; step < MAX_PAGES; step++) {
      throwIfScanAborted();
      let controls = [];
      for (let poll = 0; poll < 20 && !controls.length; poll++) {
        if (poll % 5 === 0) await scrollListToBottom();
        else await sleep(150);
        controls = collectPaginationControls();
      }
      const prev = findPrevPageButton(false);
      const active = getActivePageNumber();
      if (active === 1 || (active == null && !prev)) {
        await scrollListToTop();
        return true;
      }
      const first = findPageNumberButton(1);
      const target = first || (prev && prev.el);
      if (!target) return false;
      const beforeSig = listSignature();
      target.click();
      if (!(await waitForListChange(beforeSig))) return false;
      if (first) {
        await scrollListToTop();
        return true;
      }
    }
    return false;
  }

  async function scrapeDomPages(hooks) {
    const { onStatus, onItem, cutoff, now } = hooks;
    const H = hydrateApi();
    const totalExpected = readAppliedTrackerCount();
    const scanStats = {
      pages: [],
      endReason: null,
      cumulative: 0,
      totalExpected: totalExpected,
      incompletePages: [],
    };

    if (globalThis.BasvuruTrackerParse && globalThis.BasvuruTrackerParse.resetDedupeCounter) {
      globalThis.BasvuruTrackerParse.resetDedupeCounter();
    }

    if (ensureAppliedTab()) {
      onStatus('Ba\u015fvuruldu sekmesine ge\u00e7ildi\u2026', { page: 0, pct: 2, totalExpected });
      await sleep(1200);
    }

    onStatus(
      'Liste bekleniyor\u2026' + (totalExpected ? ' (hedef ' + totalExpected + ')' : ''),
      { page: 0, pct: 3, totalExpected }
    );
    const hasRows = await waitForRows(18000);
    if (!hasRows) {
      scanStats.endReason = 'no_rows';
      return { rows: [], scanStats };
    }

    await goToFirstPage();

    const all = [];
    const seen = new Set();
    let page = 0;
    let stagnant = 0;
    let previousSig = null;
    let outsidePages = 0;
    const incompletePages = [];

    while (page < MAX_PAGES) {
      throwIfScanAborted();
      page += 1;

      // After a navigation, wait for signature change / skeletons to appear before reading.
      if (previousSig) {
        const started = await waitForPageHydrationStart(previousSig, { timeoutMs: 12000 });
        if (started === 'empty' || pageShowsNoMatches()) {
          scanStats.endReason = 'no_matches';
          onStatus(
            'Ba\u015fka ba\u015fvuru bulunamad\u0131 \u00b7 sonu\u00e7lar haz\u0131rlan\u0131yor \u00b7 ' +
              formatCountLabel(all.length, totalExpected),
            {
              page,
              count: all.length,
              totalExpected,
              pct: 94,
            }
          );
          break;
        }
      }

      const expInfo = H
        ? H.expectedRowsForPage({
            pageSize: 10,
            totalExpected: totalExpected,
            collectedSoFar: all.length,
          })
        : {
            expected: 10,
            isLastPage: false,
            remaining: totalExpected != null ? Math.max(0, totalExpected - all.length) : null,
          };

      if (expInfo.expected === 0) {
        scanStats.endReason = 'reached_total';
        break;
      }

      const countLabel = () => formatCountLabel(all.length, totalExpected);
      onStatus(page + '. sayfa taran\u0131yor \u00b7 ' + countLabel(), {
        page,
        count: all.length,
        totalExpected,
        pct: progressPctForPage(page, all.length, totalExpected),
      });
      await yieldUi();

      let pageCommitted = 0;
      let pageResult = await hydrateCurrentPage({
        expected: expInfo.expected,
        isLastPage: expInfo.isLastPage,
        pageIndex: page,
        timeoutMs: 8000,
        onRow: (row) => {
          if (!row || (!row.jobTitle && !row.jobId && !row.company)) return;
          const key = rowDedupeKey(row);
          if (seen.has(key)) return;
          seen.add(key);
          all.push(row);
          pageCommitted += 1;
          if (onItem) onItem(row, { page, count: all.length, totalExpected });
          onStatus(
            page +
              '. sayfa taran\u0131yor \u00b7 ' +
              formatCountLabel(all.length, totalExpected) +
              ' \u00b7 bu sayfada ' +
              pageCommitted +
              '/' +
              expInfo.expected,
            {
              page,
              count: all.length,
              totalExpected,
              pct: progressPctForPage(page, all.length, totalExpected),
            }
          );
        },
        onProgress: (hydrated, skel) => {
          onStatus(
            page +
              '. sayfa taran\u0131yor \u00b7 ' +
              formatCountLabel(all.length, totalExpected) +
              ' \u00b7 bu sayfada ' +
              Math.max(hydrated, pageCommitted) +
              '/' +
              expInfo.expected,
            {
              page,
              count: all.length,
              totalExpected,
              pct: progressPctForPage(page, all.length, totalExpected),
            }
          );
        },
      });

      const emptyStop = !!(
        pageResult.emptyState ||
        (pageResult.got === 0 && pageShowsNoMatches()) ||
        (H && H.shouldStopOnEmptyPage({ emptyState: pageResult.emptyState || pageShowsNoMatches(), got: pageResult.got }))
      );

      let retried = false;
      const needRetry =
        !emptyStop &&
        (H
          ? H.shouldRetryPageRead({
              got: pageResult.got,
              expected: expInfo.expected,
              retried: false,
              emptyState: emptyStop,
            }) && pageResult.got < expInfo.expected
          : pageResult.got < expInfo.expected);

      if (needRetry) {
        retried = true;
        await scrollListToTop();
        await sleep(350);
        await scrollListToBottom();
        await sleep(350);
        await scrollListToTop();
        const retryResult = await hydrateCurrentPage({
          expected: expInfo.expected,
          isLastPage: expInfo.isLastPage,
          pageIndex: page,
          timeoutMs: 6000,
          onRow: (row) => {
            if (!row || (!row.jobTitle && !row.jobId && !row.company)) return;
            const key = rowDedupeKey(row);
            if (seen.has(key)) return;
            seen.add(key);
            all.push(row);
            pageCommitted += 1;
            if (onItem) onItem(row, { page, count: all.length, totalExpected });
          },
        });
        if (retryResult.got >= pageResult.got) pageResult = retryResult;
      }

      // Flush any rows not yet committed (idempotent via seen)
      let added = 0;
      const skipReasons = {
        duplicate: 0,
        noTitleOrId: 0,
        orphanKept: 0,
      };
      for (let i = 0; i < pageResult.rows.length; i++) {
        const row = pageResult.rows[i];
        if (!row.jobTitle && !row.jobId && !row.company) {
          skipReasons.noTitleOrId += 1;
          continue;
        }
        const key = rowDedupeKey(row);
        if (seen.has(key)) {
          skipReasons.duplicate += 1;
          continue;
        }
        seen.add(key);
        all.push(row);
        added += 1;
        if (row._orphan) skipReasons.orphanKept += 1;
        if (onItem) onItem(row, { page, count: all.length, totalExpected });
      }

      const flagIncomplete =
        !emptyStop &&
        (H
          ? H.shouldFlagPageIncomplete({
              got: pageResult.got,
              expected: expInfo.expected,
              isLastPage: expInfo.isLastPage,
            })
          : pageResult.got < expInfo.expected && !expInfo.isLastPage);

      scanStats.pages.push({
        page,
        expected: expInfo.expected,
        got: pageResult.got,
        isLastPage: !!expInfo.isLastPage,
        remaining: expInfo.remaining,
        skeletonsRemaining: pageResult.skeletonsRemaining,
        added: added + pageCommitted,
        skipped: skipReasons,
        cumulative: all.length,
        retried,
        flaggedIncomplete: flagIncomplete,
        emptyState: emptyStop,
      });
      scanStats.cumulative = all.length;

      if (emptyStop) {
        scanStats.endReason = 'no_matches';
        onStatus(
          'Ba\u015fka ba\u015fvuru bulunamad\u0131 \u00b7 sonu\u00e7lar haz\u0131rlan\u0131yor \u00b7 ' +
            formatCountLabel(all.length, totalExpected),
          {
            page,
            count: all.length,
            totalExpected,
            pct: 94,
          }
        );
        break;
      }

      if (flagIncomplete) {
        incompletePages.push(page);
      }

      onStatus(page + '. sayfa taran\u0131yor \u00b7 ' + formatCountLabel(all.length, totalExpected), {
        page,
        count: all.length,
        totalExpected,
        pct: progressPctForPage(page, all.length, totalExpected),
      });
      await yieldUi();

      // The tracker sorts by posting date, so old applications can sit between recent ones.
      // Stop only after two whole pages in a row are outside the range.
      const ageStop = pageAgeStopDecision(pageResult.rows, cutoff, now);
      outsidePages = ageStop.stop && ageStop.inRangeCount === 0 ? outsidePages + 1 : 0;
      if (outsidePages >= 2) {
        scanStats.endReason = 'outside_range';
        onStatus(
          'Se\u00e7ilen zaman aral\u0131\u011f\u0131n\u0131n sonuna gelindi \u00b7 tarama bitiyor \u00b7 ' +
            formatCountLabel(all.length, totalExpected),
          {
            page,
            count: all.length,
            totalExpected,
            pct: 94,
          }
        );
        await yieldUi();
        break;
      }

      if (totalExpected && all.length >= totalExpected) {
        scanStats.endReason = 'reached_total';
        break;
      }

      const pageNew = added + pageCommitted;
      if (pageNew === 0) {
        stagnant += 1;
        if (stagnant >= 2) {
          const grown = await growByScrolling(all, seen, onItem, page, onStatus);
          if (grown > 0) {
            stagnant = 0;
            previousSig = listSignature();
            continue;
          }
          scanStats.endReason = 'no_new_rows';
          break;
        }
      } else {
        stagnant = 0;
      }

      // Only after a full hydrate: scroll to bottom and find next control.
      previousSig = listSignature();
      let nextAction = await resolveNextPagination({ attempts: 5 });
      if (!nextAction || !nextAction.el) {
        const grown = await growByScrolling(all, seen, onItem, page, onStatus);
        if (grown > 0) {
          stagnant = 0;
          scanStats.endReason = '';
          continue;
        }
        const retry = await resolveNextPagination({ attempts: 3 });
        if (!retry || !retry.el) {
          // Last page: never flag solely because remaining chip gap (may be duplicates in LI count)
          scanStats.endReason = 'no_next_button';
          scanStats.controls = describeListControls();
          break;
        }
        nextAction = retry;
      }
      if (isControlDisabled(nextAction.el)) {
        const grown = await growByScrolling(all, seen, onItem, page, onStatus);
        if (grown > 0) {
          stagnant = 0;
          continue;
        }
        scanStats.endReason = 'next_disabled';
        break;
      }
      const beforeSig = listSignature();
      throwIfScanAborted();
      try {
        nextAction.el.click();
      } catch (_) {
        scanStats.endReason = 'next_click_failed';
        break;
      }
      let changed = await waitForListChange(beforeSig);
      if (!changed) {
        await sleep(800);
        changed = listSignature() !== beforeSig;
      }
      if (!changed && nextAction.type === 'loadMore') {
        const grown = await growByScrolling(all, seen, onItem, page, onStatus);
        if (grown > 0) {
          stagnant = 0;
          continue;
        }
      }
      if (!changed) {
        stagnant += 1;
        if (stagnant >= 2) {
          scanStats.endReason = 'list_unchanged';
          break;
        }
      } else {
        stagnant = 0;
      }
    }

    // Final targeted re-read of flagged pages via numbered pagination (if available).
    const flagged =
      scanStats.endReason === 'no_matches' ? [] : [...new Set(incompletePages)].sort((a, b) => a - b);
    const stillIncomplete = [];
    if (flagged.length) {
      const sampleBtn = findPageNumberButton(flagged[0]) || findPageNumberButton(2) || findPageNumberButton(1);
      if (!sampleBtn) {
        // No numbered page controls — cannot re-navigate; keep flags as-is.
        stillIncomplete.push(...flagged);
      } else {
        onStatus(
          'Okunamayan sayfalar yeniden taran\u0131yor\u2026 (' + flagged.length + ')',
          {
            pct: 90,
            count: all.length,
            totalExpected,
          }
        );
        for (let fi = 0; fi < flagged.length; fi++) {
          throwIfScanAborted();
          const pageNum = flagged[fi];
          const btn = findPageNumberButton(pageNum);
          if (!btn || isControlDisabled(btn)) {
            stillIncomplete.push(pageNum);
            continue;
          }
          const beforeSig = listSignature();
          throwIfScanAborted();
          try {
            btn.click();
          } catch (_) {
            stillIncomplete.push(pageNum);
            continue;
          }
          await waitForPageHydrationStart(beforeSig, { timeoutMs: 8000 });
          const pageStat = scanStats.pages.find((p) => p.page === pageNum);
          const expectN =
            pageStat && pageStat.expected != null
              ? pageStat.expected
              : H
                ? H.expectedRowsForPage({
                    totalExpected: totalExpected,
                    collectedSoFar: Math.max(0, (pageNum - 1) * 10),
                  }).expected
                : 10;
          let addedHere = 0;
          await hydrateCurrentPage({
            expected: expectN,
            isLastPage: false,
            pageIndex: pageNum,
            timeoutMs: 7000,
            onRow: (row) => {
              if (!row || (!row.jobTitle && !row.jobId && !row.company)) return;
              const key = rowDedupeKey(row);
              if (seen.has(key)) return;
              seen.add(key);
              all.push(row);
              addedHere += 1;
              if (onItem) onItem(row, { page: pageNum, count: all.length, totalExpected });
            },
          });
          scanStats.pages.push({
            page: pageNum,
            reread: true,
            expected: expectN,
            added: addedHere,
            cumulative: all.length,
          });
          if (addedHere < expectN && !(totalExpected && all.length >= totalExpected)) {
            stillIncomplete.push(pageNum);
          }
          onStatus(
            pageNum +
              '. sayfa yeniden okunuyor \u00b7 ' +
              formatCountLabel(all.length, totalExpected),
            { pct: 91, count: all.length, totalExpected }
          );
        }
      }
    }

    // Drop last-page false positives from any remaining flags
    const cleanedIncomplete = stillIncomplete.filter((p) => {
      const st = scanStats.pages.filter((x) => x.page === p && !x.reread).pop();
      if (!st) return true;
      if (H && H.shouldFlagPageIncomplete) {
        return H.shouldFlagPageIncomplete({
          got: st.got,
          expected: st.expected,
          isLastPage: st.isLastPage,
        });
      }
      return !st.isLastPage && st.got < st.expected;
    });

    scanStats.incompletePages = cleanedIncomplete;
    scanStats.cumulative = all.length;
    if (!scanStats.endReason) {
      scanStats.endReason = page >= MAX_PAGES ? 'max_pages' : 'done';
    }
    if (scanStats.endReason === 'no_matches' || scanStats.endReason === 'outside_range') {
      scanStats.incompletePages = [];
      scanStats.incompleteMessage = null;
    } else if (totalExpected && all.length < totalExpected) {
      scanStats.incompleteMessage = H
        ? H.formatIncompleteEnd(all.length, totalExpected, cleanedIncomplete)
        : all.length + ' / ' + totalExpected + ' \u2014 baz\u0131 ba\u015fvurular okunamad\u0131';
    } else if (cleanedIncomplete.length) {
      // Collected enough vs chip but some pages still short — still report lightly
      scanStats.incompleteMessage = H
        ? H.formatIncompleteEnd(all.length, totalExpected || all.length, cleanedIncomplete)
        : null;
    }
    return { rows: all, scanStats };
  }

  // ---------- API mode (MAIN-world api-hook.js + tracker-api-runner.js) ----------
  function apiLib() {
    return globalThis.BasvuruTrackerApi || null;
  }

  async function scrapeViaApi(hooks) {
    const runner = globalThis.BasvuruTrackerApiRunner;
    if (!runner || !apiLib()) {
      return { ok: false, reason: 'no_capture', rows: [], scanStats: { mode: 'api' } };
    }
    return runner.run(hooks, {
      jobLinksOnPage,
      jobIdFromHref,
      parseDomCard,
      resolveNextPagination,
      isControlDisabled,
      goToFirstPage,
    });
  }

  async function runScrape(hooks) {
    const scanToken = hooks && hooks.scanToken != null ? hooks.scanToken : activeScanToken;
    const stale = () => scanToken != null && scanToken !== scanGeneration;
    const rawStatus = hooks.onStatus;
    const rawItem = hooks.onItem;
    const onStatus = (msg, meta) => {
      if (suppressScanStatus || stale()) return;
      if (rawStatus) rawStatus(msg, meta);
    };
    const onItem = (row, meta) => {
      if (suppressScanStatus || stale()) return;
      if (rawItem) rawItem(row, meta);
    };
    const rangeId = hooks.rangeId;
    const abortHooks = {
      isAborted: () => stale(),
      sleep: (ms) => sleep(ms),
      bindAbort: bindScanAbort,
      scanToken: scanToken,
    };
    const range = rangeMeta(rangeId || '1y');
    const now = new Date();
    const cutoff = cutoffForRange(range.id, now);
    const A = apiLib();
    const chipTotal = readAppliedTrackerCount();
    if (globalThis.BasvuruTrackerParse && globalThis.BasvuruTrackerParse.resetDedupeCounter) {
      globalThis.BasvuruTrackerParse.resetDedupeCounter();
    }

    let allMapped = [];
    let scanStats = null;
    let mode = 'dom';

    onStatus(
      A && A.formatModeStatus
        ? A.formatModeStatus('api', 0, chipTotal) + ' \u00b7 ba\u015flat\u0131l\u0131yor\u2026'
        : 'H\u0131zl\u0131 tarama deneniyor\u2026',
      { pct: 3, mode: 'api', totalExpected: chipTotal, count: 0 }
    );

    let apiResult = null;
    try {
      apiResult = await scrapeViaApi(Object.assign({ onStatus: onStatus, onItem: onItem, chipTotal: chipTotal }, abortHooks));
    } catch (err) {
      if (isScanAbortedError(err) || stale()) throw isScanAbortedError(err) ? err : scanAbortError();
      apiResult = {
        ok: false,
        reason: 'replay_error',
        replayError: String(err && err.message ? err.message : err),
        rows: [],
        parsedCount: 0,
      };
    }

    const decision = A
      ? A.shouldFallbackToDom({
          captured: !!(apiResult && apiResult.reason !== 'no_capture'),
          parsedCount: (apiResult && (apiResult.parsedCount || (apiResult.rows && apiResult.rows.length))) || 0,
          chipTotal: chipTotal,
          replayError: apiResult && !apiResult.ok && apiResult.reason === 'replay_error' ? apiResult.replayError || 'error' : null,
        })
      : { fallback: true, reason: 'no_api_lib' };

    // no_capture → captured false
    if (apiResult && apiResult.reason === 'no_capture') {
      decision.fallback = true;
      decision.reason = 'no_capture';
    }

    if (stale()) throw scanAbortError();

    if (apiResult && apiResult.ok && apiResult.rows && apiResult.rows.length && !decision.fallback) {
      mode = 'api';
      allMapped = apiResult.rows;
      scanStats = apiResult.scanStats || { mode: 'api', cumulative: allMapped.length, totalExpected: chipTotal };
      scanStats.mode = 'api';
      onStatus(
        (A && A.formatModeStatus ? A.formatModeStatus('api', allMapped.length, chipTotal) : '') +
          ' \u00b7 tamamland\u0131',
        { pct: 94, mode: 'api', count: allMapped.length, totalExpected: chipTotal }
      );
    } else {
      mode = 'dom';
      const why = (decision && decision.reason) || (apiResult && apiResult.reason) || 'fallback';
      onStatus(
        (A && A.formatModeStatus
          ? A.formatModeStatus('dom', 0, chipTotal)
          : 'Sayfa modu') +
          ' \u00b7 h\u0131zl\u0131 tarama kullan\u0131lamad\u0131, sayfa sayfa taran\u0131yor',
        { pct: 6, mode: 'dom', totalExpected: chipTotal, count: 0 }
      );
      const scraped = await scrapeDomPages({
        onStatus: (msg, meta) =>
          onStatus(
            msg,
            Object.assign({}, meta || {}, {
              mode: 'dom',
              totalExpected:
                meta && meta.totalExpected != null ? meta.totalExpected : chipTotal,
            })
          ),
        onItem,
        cutoff,
        now,
        scanToken: scanToken,
      });
      if (stale()) throw scanAbortError();
      allMapped = scraped.rows || scraped;
      scanStats = scraped.scanStats || {};
      scanStats.mode = 'dom';
      scanStats.apiFallbackReason = why;
      if (chipTotal && !scanStats.totalExpected) scanStats.totalExpected = chipTotal;
    }

    if (stale()) throw scanAbortError();
    if (!allMapped.length) {
      throw new Error(
        'Ba\u015fvuru listesi okunamad\u0131. LinkedIn\u2019de \u00abBa\u015fvuruldu\u00bb sayfas\u0131nda oldu\u011fundan emin olup yeniden dene.'
      );
    }

    onStatus('Sonu\u00e7lar haz\u0131rlan\u0131yor\u2026', { pct: 96, mode });

    // Always filter to the selected cutoff. DOM paging may also stop early
    // when pageAgeStopDecision sees a confident out-of-range streak.
    const applications = allMapped.filter((a) => isWithinCutoff(a.appliedAt, cutoff, now));
    scrubCrossCompanyLogos(applications);

    if (!applications.length && allMapped.length) {
      throw new Error(
        'Tarama ' +
          allMapped.length +
          ' ba\u015fvuru buldu ama se\u00e7ilen zaman aral\u0131\u011f\u0131nda hi\u00e7 ba\u015fvuru yok. Daha geni\u015f bir aral\u0131k se\u00e7ip yeniden dene.'
      );
    }

    const uniqueCompanies = new Set(
      applications.map((a) => (a.company || '').trim()).filter(Boolean)
    ).size;
    const sum =
      globalThis.BasvuruStatus && globalThis.BasvuruStatus.summarizeStatuses
        ? globalThis.BasvuruStatus.summarizeStatuses(applications)
        : null;
    const viewed = sum ? sum.counts.viewed : applications.filter((a) => a.applicationViewed).length;
    const cvDownloaded = sum
      ? sum.counts.cv
      : applications.filter((a) => a.cvDownloaded).length;
    const responseYes = applications.filter((a) => {
      const r = (a.response || '').toLowerCase();
      return r === 'yes' || r === 'true' || r === 'olumlu';
    }).length;
    const repostedWithoutView = sum
      ? sum.counts.repostUnseen
      : applications.filter((a) => a.repostedWithoutView).length;
    const reposted = applications.filter(
      (a) =>
        a.statusId === 'repostUnseen' ||
        a.repostedWithoutView ||
        YENIDEN_RE.test(a.postingStatus || '') ||
        YENIDEN_RE.test(a.publishedAt || '')
    ).length;

    const scrapedAt = now.toISOString();
    const scrapedAtDisplay = formatTrtDisplay(now);

    const snapshot = {
      scrapedAt,
      scrapedAtDisplay,
      cutoff,
      range: range.id,
      rangeLabel: range.label,
      count: applications.length,
      scrapeMode: mode,
      scanStats: scanStats
        ? Object.assign({}, scanStats, {
            mode: mode,
            crawledRaw: allMapped.length,
            rangeFiltered: applications.length,
          })
        : { mode: mode, crawledRaw: allMapped.length, rangeFiltered: applications.length },
      kpis: {
        total: applications.length,
        uniqueCompanies,
        viewed,
        cvDownloaded,
        responseYes,
        reposted,
        repostedWithoutView,
      },
      applications,
    };

    const signalSum = viewed + cvDownloaded + reposted;
    if (applications.length >= SAFETY_MIN_COUNT && signalSum === 0) {
      onStatus(
        'Uyar\u0131: ' +
          applications.length +
          ' ba\u015fvurunun hi\u00e7birinde g\u00f6r\u00fcnt\u00fclenme, CV indirme veya yeniden yay\u0131n bilgisi bulunamad\u0131; sonu\u00e7lar yine de kaydediliyor.',
        { pct: 97, mode }
      );
    }

    if (stale()) throw scanAbortError();
    let knewPrevious = false;
    let previousSnapshot;
    try {
      const prevStored = await chrome.storage.local.get(STORAGE_SNAPSHOT);
      knewPrevious = true;
      previousSnapshot = prevStored ? prevStored[STORAGE_SNAPSHOT] : undefined;
    } catch (_) {}
    if (stale()) throw scanAbortError();

    await chrome.storage.local.set({
      [STORAGE_SNAPSHOT]: snapshot,
      [STORAGE_RANGE]: range.id,
    });
    if (stale()) {
      try {
        if (knewPrevious && previousSnapshot) {
          await chrome.storage.local.set({ [STORAGE_SNAPSHOT]: previousSnapshot });
        } else if (knewPrevious) {
          await chrome.storage.local.remove(STORAGE_SNAPSHOT);
        }
      } catch (_) {}
      throw scanAbortError();
    }

    onStatus(
      'Tamamland\u0131 \u00b7 ' +
        applications.length +
        ' ba\u015fvuru \u00b7 ' +
        uniqueCompanies +
        ' \u015firket \u00b7 ' +
        range.label,
      { pct: 100 }
    );
    return snapshot;
  }
  function blankAnchorHtml(href, label) {
    return '<a href="' + href + '" target="_blank" rel="noopener noreferrer">' + label + '</a>';
  }

  function creditFooterHtml(extraClass) {
    const cls = extraClass ? ' credit ' + extraClass : ' credit';
    return (
      '<div class="' +
      cls.trim() +
      '">' +
      '<div class="credit-name">' +
      CREDIT_NAME +
      '</div>' +
      '<div class="credit-links">' +
      blankAnchorHtml(CREDIT_WEB, 'boraturkoglu.com') +
      '<span class="credit-sep">\u00b7</span>' +
      blankAnchorHtml(CREDIT_LI, 'LinkedIn') +
      '<span class="credit-sep">\u00b7</span>' +
      blankAnchorHtml(CREDIT_GH, 'GitHub') +
      '</div></div>'
    );
  }

  function q(panel, sel) {
    if (!panel) return null;
    const root = panel.shadowRoot || panel;
    return root.querySelector(sel);
  }

  function dismissPanel(panel) {
    const p = panel || document.getElementById(PANEL_ID);
    if (p && p.parentNode) p.parentNode.removeChild(p);
    try {
      chrome.storage.local.remove(STORAGE_PANEL_COLLAPSED);
    } catch (_) {}
  }

  function setPanelCollapsed(panel, collapsed) {
    if (!panel) return;
    if (collapsed) {
      dismissPanel(panel);
      return;
    }
    panel.classList.remove('bsp-collapsed');
  }

  function setPanelPhase(panel, phase) {
    if (!panel) return;
    const rootEl = q(panel, '.bsp-root');
    if (rootEl) rootEl.setAttribute('data-phase', phase || 'idle');
    const label = q(panel, '#basvuru-scrape-phase');
    const U = globalThis.BasvuruScrapePanelUi;
    if (label) label.textContent = U && U.phaseLabel ? U.phaseLabel(phase) : (phase || '');
    if (U && U.setJokes) U.setJokes(panel, phase === 'scanning');
  }

  function eachStopButton(fn) {
    const panel = document.getElementById(PANEL_ID);
    if (!panel) return;
    const ids = ['#basvuru-scrape-stop', '#basvuru-scrape-stop-mini'];
    for (let i = 0; i < ids.length; i++) {
      const btn = q(panel, ids[i]);
      if (btn) fn(btn);
    }
  }

  function setStopVisible(on) {
    eachStopButton((btn) => {
      btn.hidden = !on;
      if (on) btn.disabled = false;
    });
  }

  function ensureStopButton(panel) {
    if (!panel) return;
    const actions = q(panel, '.bsp-actions');
    if (actions && !q(panel, '#basvuru-scrape-stop')) {
      const btn = document.createElement('button');
      btn.id = 'basvuru-scrape-stop';
      btn.type = 'button';
      btn.className = 'bsp-stop';
      btn.hidden = true;
      btn.textContent = 'Durdur';
      actions.insertBefore(btn, actions.firstChild);
    }
    const mini = q(panel, '.bsp-mini');
    if (mini && !q(panel, '#basvuru-scrape-stop-mini')) {
      const btn = document.createElement('button');
      btn.id = 'basvuru-scrape-stop-mini';
      btn.type = 'button';
      btn.className = 'bsp-stop';
      btn.hidden = true;
      btn.textContent = 'Durdur';
      mini.appendChild(btn);
    }
  }

  function bindStopClicks(panel) {
    const ids = ['#basvuru-scrape-stop', '#basvuru-scrape-stop-mini'];
    for (let i = 0; i < ids.length; i++) {
      const btn = q(panel, ids[i]);
      if (!btn || btn.dataset.stopWired) continue;
      btn.dataset.stopWired = '1';
      btn.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        requestStop();
      });
    }
  }

  function requestStop() {
    if (!scanBound || scanBound !== scanGeneration) return;
    suppressScanStatus = true;
    eachStopButton((btn) => {
      btn.disabled = true;
    });
    abortScanGeneration();
    try {
      window.postMessage({ source: API_MSG_SOURCE, type: 'replay-abort-all' }, '*');
    } catch (_) {}
    showStoppedPanel();
  }

  function showStoppedPanel() {
    const panel = document.getElementById(PANEL_ID);
    if (!panel) return;
    setPanelPhase(panel, 'stopped');
    const statusEl = q(panel, '#basvuru-scrape-status');
    if (statusEl) {
      statusEl.removeAttribute('data-total');
      statusEl.textContent = 'Tarama durduruldu. K\u0131smi sonu\u00e7 kaydedilmedi.';
    }
    const startBtn = q(panel, '#basvuru-scrape-start');
    if (startBtn) {
      startBtn.disabled = false;
      startBtn.textContent = 'Ba\u015flat';
    }
    setStopVisible(false);
    const keep = q(panel, '#basvuru-scrape-keepopen');
    if (keep) keep.hidden = true;
    chrome.storage.local.get(STORAGE_SNAPSHOT, (data) => {
      if (!suppressScanStatus) return;
      const live = document.getElementById(PANEL_ID);
      const resultsBtn = q(live, '#basvuru-scrape-results');
      if (!resultsBtn) return;
      const snap = data && data[STORAGE_SNAPSHOT];
      const has = !!(snap && Array.isArray(snap.applications) && snap.applications.length);
      const U = globalThis.BasvuruScrapePanelUi;
      const show =
        U && U.shouldShowGoToResults
          ? U.shouldShowGoToResults({ scanning: false, hasSnapshot: has, stopped: true })
          : has;
      resultsBtn.hidden = !show;
    });
  }

  function ensurePanel() {
    let panel = document.getElementById(PANEL_ID);
    if (panel) {
      ensureResultsButton(panel);
      ensureStopButton(panel);
      const U0 = globalThis.BasvuruScrapePanelUi;
      if (U0 && U0.watchHostTheme) U0.watchHostTheme(panel, document);
      return panel;
    }
    panel = document.createElement('div');
    panel.id = PANEL_ID;
    panel.setAttribute('lang', 'tr');
    panel.setAttribute('role', 'region');
    panel.setAttribute('aria-label', 'Ba\u015fvuru Taray\u0131c\u0131s\u0131');
    const shadow = panel.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = panelStyleCss();
    const inner = document.createElement('div');
    inner.className = 'bsp-root';
    inner.setAttribute('data-phase', 'idle');
    inner.setAttribute('lang', 'tr');
    const optsHtml = RANGE_OPTS.map(
      (r) =>
        '<option value="' +
        r.id +
        '"' +
        (r.id === '1y' ? ' selected' : '') +
        '>' +
        r.label +
        '</option>'
    ).join('');
    const U = globalThis.BasvuruScrapePanelUi;
    inner.innerHTML =
      U && U.panelInnerHtml
        ? U.panelInnerHtml({
            rangeOptionsHtml: optsHtml,
            creditHtml: creditFooterHtml('bsp-credit'),
          })
        : '';
    shadow.append(style, inner);
    var idleStatus = inner.querySelector('#basvuru-scrape-status');
    if (idleStatus) idleStatus.textContent = 'Haz\u0131r. Aral\u0131\u011f\u0131 se\u00e7ip Ba\u015flat\u2019a bas.';
    var idleMini = inner.querySelector('#basvuru-scrape-status-mini');
    if (idleMini) idleMini.textContent = 'Haz\u0131r';
    var keepOpenEl = inner.querySelector('#basvuru-scrape-keepopen');
    if (keepOpenEl) keepOpenEl.textContent = SCAN_KEEP_OPEN;
    if (U && U.watchHostTheme) U.watchHostTheme(panel, document);
    ensureStopButton(panel);
    document.documentElement.appendChild(panel);
    if (U && U.layoutPanel) U.layoutPanel(panel);
    return panel;
  }

  function ensureResultsButton(panel) {
    if (!panel || q(panel, '#basvuru-scrape-results')) return;
    const actions = q(panel, '.bsp-actions');
    const startBtn = q(panel, '#basvuru-scrape-start');
    if (!actions || !startBtn) return;
    const btn = document.createElement('button');
    btn.id = 'basvuru-scrape-results';
    btn.type = 'button';
    btn.className = 'bsp-results';
    btn.hidden = true;
    btn.textContent = 'Sonu\u00e7lar\u0131m';
    actions.insertBefore(btn, startBtn);
  }

  function panelStyleCss() {
    const U = globalThis.BasvuruScrapePanelUi;
    return U && U.panelCss ? U.panelCss() : '';
  }

  /** "Sonu\u00e7lar\u0131m" opens inside LinkedIn; a tab is only the fallback. */
  function openResults() {
    const view = globalThis.BasvuruResultsView;
    if (view) view.open();
    else chrome.runtime.sendMessage({ type: 'basvuru-open-results-tab' }).catch(() => {});
  }

  function wirePanel(panel) {
    ensureResultsButton(panel);
    ensureStopButton(panel);
    bindStopClicks(panel);
    if (panel.dataset.wired === '1') {
      const existingResults = q(panel, '#basvuru-scrape-results');
      if (existingResults && !existingResults.dataset.clickWired) {
        existingResults.dataset.clickWired = '1';
        existingResults.onclick = () => {
          openResults();
        };
      }
      return;
    }
    panel.dataset.wired = '1';
    const rangeEl = q(panel, '#basvuru-scrape-range');

    function liveUi() {
      const p = document.getElementById(PANEL_ID) || panel;
      if (!p) return null;
      return {
        panel: p,
        statusEl: q(p, '#basvuru-scrape-status'),
        barEl: q(p, '#basvuru-scrape-bar'),
        startBtn: q(p, '#basvuru-scrape-start'),
        resultsBtn: q(p, '#basvuru-scrape-results'),
        closeBtn: q(p, '#basvuru-scrape-close'),
        rangeEl: q(p, '#basvuru-scrape-range'),
        keepOpenEl: q(p, '#basvuru-scrape-keepopen'),
      };
    }

    function shouldShowGoToResults(state) {
      const U = globalThis.BasvuruScrapePanelUi;
      if (U && typeof U.shouldShowGoToResults === 'function') {
        return U.shouldShowGoToResults(state);
      }
      if (!state || state.scanning) return false;
      if (state.failed && !state.hasSnapshot) return false;
      return !!state.hasSnapshot;
    }

    function setGoToResultsVisible(state) {
      const ui = liveUi();
      if (!ui || !ui.resultsBtn) return;
      ui.resultsBtn.hidden = !shouldShowGoToResults(state);
    }

    chrome.storage.local.get(STORAGE_RANGE, (data) => {
      const id = data[STORAGE_RANGE] || '1y';
      const ui = liveUi();
      if (ui && ui.rangeEl && RANGE_OPTS.some((r) => r.id === id)) ui.rangeEl.value = id;
    });
    if (rangeEl) {
      rangeEl.addEventListener('change', () => {
        chrome.storage.local.set({ [STORAGE_RANGE]: rangeEl.value });
      });
    }

    function setBar(pct) {
      const ui = liveUi();
      if (!ui || !ui.barEl) return;
      const n = Math.max(0, Math.min(100, Number(pct) || 0));
      ui.barEl.style.width = n + '%';
      const prog = q(ui.panel, '#basvuru-scrape-progress');
      if (prog) prog.setAttribute('aria-valuenow', String(Math.round(n)));
      const pctEl = q(ui.panel, '#basvuru-scrape-pct');
      if (pctEl) pctEl.textContent = '%' + Math.round(n);
    }
    function setKeepOpenVisible(on) {
      const ui = liveUi();
      if (!ui || !ui.keepOpenEl) return;
      ui.keepOpenEl.hidden = !on;
    }
    function setStatus(msg, meta) {
      if (suppressScanStatus) return;
      const ui = liveUi();
      if (!ui || !ui.statusEl) return;
      var message = msg && typeof msg === 'object' ? msg : null;
      let text = message
        ? String(
            message.text != null
              ? message.text
              : message.message != null
                ? message.message
                : message.status != null
                  ? message.status
                  : ''
          )
        : String(msg || '');
      var messageMode = message && message.mode;
      var metaMode = meta && meta.mode;
      var explicitMode =
        messageMode === 'api' || messageMode === 'page'
          ? messageMode
          : metaMode === 'api' || metaMode === 'page'
            ? metaMode
            : '';
      var U = globalThis.BasvuruScrapePanelUi;
      var fields = {};
      if (message && message.count != null) fields.count = message.count;
      if (meta && meta.count != null) fields.count = meta.count;
      if (message && ('total' in message || 'totalExpected' in message)) {
        fields.total = 'total' in message ? message.total : message.totalExpected;
      }
      if (meta && ('total' in meta || 'totalExpected' in meta)) {
        fields.total = 'total' in meta ? meta.total : meta.totalExpected;
      }
      if (explicitMode) fields.mode = explicitMode;
      var payload = text;
      if (message) {
        payload = { text: text };
        if (message.count != null) payload.count = message.count;
        if ('total' in message || 'totalExpected' in message) {
          payload.total = 'total' in message ? message.total : message.totalExpected;
        }
        if (messageMode === 'api' || messageMode === 'page') payload.mode = messageMode;
      }
      if (U && U.formatPanelStatus) {
        var formatted = U.formatPanelStatus(payload, fields);
        text = formatted.text;
        if (U.rememberScanMode) U.rememberScanMode(ui.panel, formatted.scanMode);
      } else if (
        meta &&
        meta.count != null &&
        meta.totalExpected != null &&
        Number(meta.totalExpected) > 0 &&
        !/\d+\s*\/\s*\d+/.test(text) &&
        !/\d+\s*ba\u015fvuru/i.test(text)
      ) {
        text += ' \u00b7 ' + meta.count + ' / ' + meta.totalExpected;
      } else if (meta && meta.count != null && !/\d+\s*ba\u015fvuru/i.test(text) && !/\d+\s*\/\s*\d+/.test(text)) {
        text += ' \u00b7 ' + meta.count + ' ba\u015fvuru';
      }
      var totalProvided =
        (meta && ('total' in meta || 'totalExpected' in meta)) ||
        (message && ('total' in message || 'totalExpected' in message));
      if (totalProvided) {
        var known = typeof fields.total === 'number' && isFinite(fields.total) && fields.total > 0;
        ui.statusEl.setAttribute('data-total', known ? String(Math.floor(fields.total)) : 'null');
      } else {
        ui.statusEl.removeAttribute('data-total');
      }
      ui.statusEl.textContent = text;
      var pct = meta && meta.pct != null ? meta.pct : message && message.pct != null ? message.pct : null;
      if (pct != null) setBar(pct);
    }
    const closeBtn = q(panel, '#basvuru-scrape-close');
    if (closeBtn) closeBtn.onclick = () => {
      dismissPanel(document.getElementById(PANEL_ID));
    };

    async function startScrape(forcedRange, opts) {
      const fromAutostart = !!(opts && opts.fromAutostart);
      setPanelCollapsed(document.getElementById(PANEL_ID) || panel, false);
      setPanelPhase(document.getElementById(PANEL_ID) || panel, 'scanning');
      const ui0 = liveUi();
      const startBtn = ui0 && ui0.startBtn;
      if (!startBtn || startBtn.disabled) return;
      const rangeId =
        forcedRange || (ui0.rangeEl && ui0.rangeEl.value) || rangeEl.value || '1y';
      if (ui0.rangeEl) ui0.rangeEl.value = rangeId;

      // Fresh load = page 1. Avoid old go-to-page-1 click retries.
      // The console version lives only in the open page, so it must not reload it.
      if (!fromAutostart && !globalThis.BASVURU_KONSOL) {
        suppressScanStatus = false;
        chrome.storage.local.set({ [STORAGE_AUTOSTART]: true, [STORAGE_RANGE]: rangeId });
        setKeepOpenVisible(true);
        setGoToResultsVisible({ scanning: true, hasSnapshot: false });
        setStatus('Ba\u015fvuruldu sayfas\u0131 a\u00e7\u0131l\u0131yor\u2026', { pct: 1 });
        try {
          location.assign('https://www.linkedin.com/jobs-tracker/?stage=applied');
        } catch (_) {
          location.href = 'https://www.linkedin.com/jobs-tracker/?stage=applied';
        }
        return;
      }

      startBtn.disabled = true;
      startBtn.textContent = '\u00c7al\u0131\u015f\u0131yor\u2026';
      const scanToken = beginScanGeneration();
      setStopVisible(true);
      setGoToResultsVisible({ scanning: true, hasSnapshot: false });
      setBar(0);
      setKeepOpenVisible(true);
      chrome.storage.local.set({ [STORAGE_RANGE]: rangeId });
      try {
        const snapshot = await runScrape({
          onStatus: setStatus,
          rangeId,
          scanToken: scanToken,
        });
        if (scanToken !== scanGeneration) {
          if (suppressScanStatus) showStoppedPanel();
          return;
        }
        const n = (snapshot.applications || []).length;
        const ss = snapshot.scanStats || {};
        const totalExp = ss.totalExpected;
        const incompleteMsg = ss.incompleteMessage;
        const mode = snapshot.scrapeMode || ss.mode || 'dom';
        const modePrefix = mode === 'api' ? 'H\u0131zl\u0131 tarama' : 'Sayfa modu';
        const U = globalThis.BasvuruScrapePanelUi;
        const reasonNote = U && U.humanEndReason ? U.humanEndReason(ss.endReason) : '';
        let doneMsg;
        if (incompleteMsg) {
          doneMsg =
            'Tamamland\u0131 \u00b7 ' + modePrefix + ' \u00b7 ' + incompleteMsg + '. Sonu\u00e7lar haz\u0131r.';
        } else if (totalExp) {
          doneMsg =
            'Tamamland\u0131 \u00b7 ' +
            modePrefix +
            ' \u00b7 ' +
            n +
            ' / ' +
            totalExp +
            '. Sonu\u00e7lar haz\u0131r.';
        } else {
          doneMsg =
            'Tamamland\u0131 \u00b7 ' + modePrefix + ' \u00b7 ' + n + ' ba\u015fvuru. Sonu\u00e7lar haz\u0131r.';
        }
        if (reasonNote) doneMsg += ' \u00b7 ' + reasonNote;
        if (incompleteMsg && ss.controls) doneMsg += ' \u00b7 d\u00fc\u011fmeler: ' + ss.controls;
        setStatus(doneMsg, { pct: 100, count: n, totalExpected: totalExp, mode });
        setPanelPhase(document.getElementById(PANEL_ID) || panel, 'done');
        setGoToResultsVisible({ scanning: false, hasSnapshot: true });
        openResults();
        const ui1 = liveUi();
        if (ui1 && ui1.startBtn) {
          ui1.startBtn.disabled = false;
          ui1.startBtn.textContent = 'Tekrar ba\u015flat';
        }
      } catch (err) {
        if (isScanAbortedError(err) || scanToken !== scanGeneration) {
          if (suppressScanStatus) showStoppedPanel();
          return;
        }
        const detail = String(err && err.message ? err.message : err);
        setStatus(
          'Bir sorun olu\u015ftu. Sayfay\u0131 yenileyip yeniden dene.' +
            (detail ? ' (ayr\u0131nt\u0131: ' + detail + ')' : ''),
          { pct: 0 }
        );
        setPanelPhase(document.getElementById(PANEL_ID) || panel, 'error');
        setGoToResultsVisible({ scanning: false, hasSnapshot: false, failed: true });
        const ui1 = liveUi();
        if (ui1 && ui1.startBtn) {
          ui1.startBtn.disabled = false;
          ui1.startBtn.textContent = 'Ba\u015flat';
        }
      } finally {
        if (scanBound === scanToken) {
          endScanGeneration(scanToken);
          setStopVisible(false);
          setKeepOpenVisible(false);
        }
      }
    }

    const startBtn = q(panel, '#basvuru-scrape-start');
    if (startBtn) startBtn.onclick = () => startScrape();
    const resultsBtn = q(panel, '#basvuru-scrape-results');
    if (resultsBtn) {
      resultsBtn.dataset.clickWired = '1';
      resultsBtn.onclick = () => {
        openResults();
      };
    }
    window.__basvuruStartScrape = startScrape;
  }

  function mount() {
    const panel = ensurePanel();
    wirePanel(panel);
    return panel;
  }

  function isAppliedTrackerLocation() {
    try {
      const u = new URL(location.href);
      if (!/(^|\.)linkedin\.com$/i.test(u.hostname)) return false;
      const path = (u.pathname || '').replace(/\/+$/, '') || '/';
      const onTracker =
        /(^|\/)jobs-tracker(\/|$)/.test(path) || /(^|\/)jobs\/tracker(\/|$)/.test(path);
      if (!onTracker) return false;
      const stage = (u.searchParams.get('stage') || '').toLowerCase();
      if (stage && stage !== 'applied') return false;
      if (/\/(interviewed|interviewing|interview|archived|saved)(\/|$)/.test(path)) return false;
      return true;
    } catch (_) {
      return false;
    }
  }

  function openPanelWithoutScan() {
    const existed = !!document.getElementById(PANEL_ID);
    const panel = mount();
    setPanelCollapsed(panel, false);
    if (!panel.isConnected) document.documentElement.appendChild(panel);
    const U = globalThis.BasvuruScrapePanelUi;
    if (U && U.layoutPanel) U.layoutPanel(panel);
    if (!existed) setPanelPhase(panel, 'idle');
    return panel;
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg) return;
    if (msg.type === 'basvuru-open-panel') {
      try {
        openPanelWithoutScan();
        sendResponse({ ok: true });
      } catch (err) {
        sendResponse({ ok: false, error: String(err && err.message ? err.message : err) });
      }
      return;
    }
    if (msg.type !== 'basvuru-start') return;
    mount();
    const start = window.__basvuruStartScrape;
    if (typeof start === 'function') {
      // Message start: still go through fresh-page path unless already autostarting.
      Promise.resolve(start(msg.range)).then(
        () => sendResponse({ ok: true }),
        (err) => sendResponse({ ok: false, error: String(err) })
      );
      return true;
    }
    sendResponse({ ok: false, error: 'panel yok' });
  });

  chrome.storage.local.get([STORAGE_AUTOSTART, STORAGE_RANGE, STORAGE_OPEN_PANEL], (data) => {
    try {
      chrome.storage.local.remove(STORAGE_PANEL_COLLAPSED);
    } catch (_) {}
    if (data[STORAGE_OPEN_PANEL] && isAppliedTrackerLocation()) {
      chrome.storage.local.remove([STORAGE_OPEN_PANEL, STORAGE_AUTOSTART]);
      openPanelWithoutScan();
      return;
    }
    if (data[STORAGE_AUTOSTART]) {
      const panel = mount();
      setPanelCollapsed(panel, false);
      chrome.storage.local.remove(STORAGE_AUTOSTART);
      const live = document.getElementById(PANEL_ID);
      if (live) {
        const st = q(live, '#basvuru-scrape-status');
        if (st) st.textContent = 'Ba\u015fvuruldu sayfas\u0131 a\u00e7\u0131l\u0131yor\u2026';
        setPanelPhase(live, 'scanning');
      }
      setTimeout(() => {
        if (typeof window.__basvuruStartScrape === 'function') {
          window.__basvuruStartScrape(data[STORAGE_RANGE] || '1y', { fromAutostart: true });
        }
      }, 900);
      return;
    }
  });
})();

  ac();
  console.info('Başvuru İstatistik hazır: sağdaki panelden Başlat’a bas. Bitince sonuç dosyası indirilir.');
})();
