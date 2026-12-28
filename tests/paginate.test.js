'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../tracker-paginate.js');

test('satır menüsü sayfa düğmesi sayılmaz', () => {
  for (const l of ['Daha fazla', 'Daha fazla seçenek', 'Daha fazla işlem göster: Backend Developer', 'More options', 'Sil', 'Arşivle', 'Aşamayı değiştir', 'Evet', 'No', 'Not ekle']) {
    assert.equal(P.isPaginationCandidate(l, '', ''), false, l);
  }
});

test('ileri, sayfa ve daha fazla yükle düğmeleri tanınır', () => {
  for (const l of ['İleri', 'Next', 'Sonraki', 'Sonraki sayfa', 'Go to next page', 'View next page']) assert.equal(P.isNextLabel(l, ''), true, l);
  for (const l of ['Daha fazla göster', 'Show more results', 'Load more']) assert.equal(P.isLoadMoreLabel(l, ''), true, l);
  assert.equal(P.isPaginationCandidate('Sayfa 12', '12', ''), true);
});

test('daha fazla yükle, sayfa düğmesi beklenirken seçilmez', () => {
  const c = [{ label: 'Daha fazla göster', text: '' }];
  assert.equal(P.pickPaginationAction(c, { currentPage: 1, allowLoadMore: false }), null);
  assert.equal(P.pickPaginationAction(c, { currentPage: 1, allowLoadMore: true }).type, 'loadMore');
});
