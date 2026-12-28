'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../status.js');
const P = require('../tracker-parse.js');
const H = require('../tracker-hydrate.js');
const R = require('../tracker-rsc.js');
const A = require('../tracker-api.js');

const applied = (t) => P.parseTrackerRowText(t).appliedAt;

test('başvuru tarihi Türkçe, kısaltılmış ve İngilizce yazımda okunur', () => {
  assert.equal(applied('Yazılımcı Acme 2 hafta önce başvurdu'), '2 hafta önce başvurdu');
  assert.equal(applied('Yazılımcı Acme 2 hf. önce başvurdu'), '2 hafta önce başvurdu');
  assert.equal(applied('Yazılımcı Acme dün başvurdu'), '1 gün önce başvurdu');
  assert.equal(applied('Dev Acme Applied 2 weeks ago'), '2 hafta önce başvurdu');
  assert.equal(applied('Dev Acme Applied 5m ago'), '5 dakika önce başvurdu');
  assert.equal(applied('Dev Acme Applied 5mo ago'), '5 ay önce başvurdu');
  assert.equal(applied('Dev Acme Applied an hour ago'), '1 saat önce başvurdu');
});

test('ilan tarihi başvuru tarihi sanılmaz', () => {
  assert.equal(applied('Dev Posted 3 days ago Applied 2w ago'), '2 hafta önce başvurdu');
  assert.equal(applied('3 gün önce yayınladı'), null);
  const row = P.parseTrackerRowText('Dev Applied 2w ago Reposted 3d ago');
  assert.equal(row.publishedAt, '3 gün önce yeniden yayınladı');
  assert.equal(S.applicationStatus(row).id, 'repostUnseen');
});

test('aralık filtresi İngilizce tarihte de eler', () => {
  const now = new Date('2026-12-28T12:00:00');
  assert.equal(P.isWithinCutoff('Applied 5mo ago', '2026-11-28', now), false);
  assert.equal(P.isWithinCutoff('Applied 2w ago', '2026-11-28', now), true);
});

test('toplam sayısı binlik ayraçla okunur, tarih sayı sanılmaz', () => {
  const n = H.parseAppliedCountFromChipText;
  assert.equal(n('Başvuruldu · 683'), 683);
  assert.equal(n('Başvuruldu (683)'), 683);
  assert.equal(n('Başvuruldu 1.234'), 1234);
  assert.equal(n('Applied · 1,234'), 1234);
  assert.equal(n('Applied 2w ago'), null);
  assert.equal(n('Applied 2 weeks ago'), null);
  assert.equal(n('Başvuruldu'), null);
});

test('RSC satırı İngilizce metinden okunur', () => {
  const row = R.rowFromContent('4000000001', R.collectRowContent([
    ['$', 'p', null, { children: 'Backend Developer' }],
    ['$', 'p', null, { children: 'Acme · Berlin (Remote)' }],
    ['$', 'p', null, { children: 'Applied 2w ago' }],
    ['$', 'p', null, { children: 'Application viewed' }],
  ]));
  assert.equal(row.jobTitle, 'Backend Developer');
  assert.equal(row.company, 'Acme');
  assert.equal(row.appliedAt, '2 hafta önce başvurdu');
  assert.equal(row.statusId, 'viewed');
});

test('JSON satırında listedAt başvuru tarihinin yerine geçmez', () => {
  const now = Date.parse('2026-12-28T12:00:00Z');
  const out = A.parseTrackerApiResponse({ elements: [{
    entityUrn: 'urn:li:fsd_jobPosting:4000000001', title: 'Dev', companyName: 'Acme',
    listedAt: now - 60 * 864e5, insight: 'Applied 3 days ago',
  }] }, { now });
  assert.equal(out.rows[0].appliedAt, '3 gün önce başvurdu');
});
