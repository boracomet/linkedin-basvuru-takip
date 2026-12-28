'use strict';
const test = require('node:test');
const assert = require('node:assert');
require('../status.js');
const S = globalThis.BasvuruStatus;
const M = require('../job-marks.js');
const F = require('../festive.js');

test('verified-job suffix is removed once and other titles stay as they are', () => {
  assert.strictEqual(S.cleanJobTitle('Full Stack Developer (Doğrulanmış iş ilanı)Full Stack Developer'), 'Full Stack Developer');
  assert.strictEqual(S.cleanJobTitle('Engineer (Serverless, AWS)'), 'Engineer (Serverless, AWS)');
});

test('relative dates move forward with the time since the scan', () => {
  const now = Date.parse('2026-12-28T12:00:00Z');
  assert.strictEqual(M.ageToday('3 hafta önce başvurdu', '2026-12-28T01:00:00Z', now), '3 hafta önce başvurdu');
  assert.match(M.ageToday('3 hafta önce başvurdu', '2026-11-28T12:00:00Z', now), /^1 ay önce/);
  assert.strictEqual(M.ageToday('', '2026-11-28T12:00:00Z', now), '');
});

test('chip wording separates this job from the same company', () => {
  const item = { title: 'Go Dev', relativeLabel: '2 ay önce', statusId: 'viewed' };
  const job = M.describe({ thisJob: true, otherCount: 0, modalCount: 1, companyName: 'OBSS', items: [item] });
  assert.strictEqual(job.chip, 'Başvurdun · 2 ay önce · Görüntülendi');
  const co = M.describe({ thisJob: false, modalCount: 4, companyName: 'OBSS', items: [item] });
  assert.strictEqual(co.chip, 'Bu firmaya 4 başvuru · son 2 ay önce');
});

test('festive art shows from 1 December to 10 January only', () => {
  const on = (y, m, d) => F.active(new Date(y, m - 1, d));
  assert.deepStrictEqual([on(2026, 11, 30), on(2026, 12, 1), on(2027, 1, 10), on(2027, 1, 11)], [false, true, true, false]);
});
