// Lancer : node --test tests/   (aucun appel réseau)
const test = require('node:test'), eq = require('node:assert').strictEqual, C = require('../app/src/main/assets/core.js');
test('mot-clé tiré du nom', () => {
  for (const [a, b] of [['Airbus SE', 'Airbus'], ['LVMH Moët Hennessy - Louis Vuitton, Société Européenne', 'LVMH'], ["L'Oréal S.A.", "L'Oréal"], ['BNP Paribas SA', 'BNP Paribas'],
    ['The Coca-Cola Company', 'Coca-Cola'], ['Apple Inc.', 'Apple'], ['NVIDIA Corporation', 'NVIDIA'], ['Meta Platforms, Inc.', 'Meta'], ['ASML Holding N.V.', 'ASML'], ['Société Générale Société anonyme', 'Société Générale']]) eq(C.keyword(a), b);
});
test('valeur citée dans un titre', () => {
  eq(C.mentions("L’Oréal grimpe", "L'Oréal"), true); eq(C.mentions('Pineapple Pay', 'Apple'), false); eq(C.mentions('Societe Generale recule', 'Société Générale'), true);
});
test('nombres et dates', () => {
  eq(C.number('1 234,56'), 1234.56); eq(C.number('abc'), null); eq(C.number('-3'), null);
  eq(C.date('2026-12-22 16:51:11'), Date.UTC(2026, 11, 22, 16, 51, 11)); eq(C.date('n/a'), 0);
});
test('cours et variation', () => {
  const q = C.quote('X', { meta: { regularMarketPrice: 110, chartPreviousClose: 100, currentTradingPeriod: { regular: { start: 10, end: 20 } } }, timestamp: [10, 11, 12], indicators: { quote: [{ close: [1, null, 3] }] } });
  eq(q.pts.length, 2); eq(C.pct(q.p, q.prev), 10); eq(C.isOpen(q, 15), true); eq(C.isOpen(q, 20), false); eq(C.pct(1, 0), null);
});
test('doublons retirés, récents en premier', () => {
  const l = C.merge([[{ title: 'Été : hausse', t: 1 }], [{ title: 'Ete - Hausse !', t: 5 }, { title: 'Autre', t: 3 }]], 10);
  eq(l.length, 2); eq(l[0].t, 5);
});
test('mise à jour proposée seulement si plus récente', () => {
  const rel = v => ({ tag_name: v, body: 'x', assets: [{ name: 'lacote.apk', browser_download_url: 'u' }] });
  eq(C.update(rel('v10'), '9').v, 10); eq(C.update(rel('v9'), '9'), null); eq(C.update({ tag_name: 'v10', assets: [] }, '9'), null); eq(C.update({}, '9'), null);
});
test('avis traduits', () => {
  for (const [a, b] of [['Overweight', 'Acheter'], ['Underweight', 'Vendre'], ['Equal-Weight', 'Garder'], ['Market Perform', 'Garder'], ['Underperform', 'Vendre'], ['Outperform', 'Acheter'], ['In-Line', 'Garder'], ['Strong Buy', 'Acheter']]) eq(C.grade(a), b);
  eq(C.move('Reduce 25.99%').text, 'A réduit de 25,99 %'); eq(C.move('Buy ').dir, 1); eq(C.move('').dir, 0);
});
