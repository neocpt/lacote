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
test('évolution des avis', () => {
  const t = C.trend([{ period: '0m', strongBuy: 11, buy: 40, hold: 12, sell: 2 }, { period: '-3m', strongBuy: 10, buy: 49, hold: 2, sell: 1 }]);
  eq(t.now, 78); eq(t.old, 95); eq(t.dir, -1); eq(C.trend([]), null); eq(C.trend(undefined), null);
});
test('un seul avis par banque, le plus récent', () => {
  const D = 86400, now = 1000 * D, h = (firm, d, g) => ({ firm, epochGradeDate: now - d * D, toGrade: g });
  const l = C.banks([h('A', 50, 'x'), h('A', 5, 'y'), h('B', 200, 'z'), h('C', 400, 'z')], now);
  eq(l.length, 2); eq(l[0].toGrade, 'y'); eq(C.banks(undefined, now).length, 0);
  eq(C.banks([...'ABCDEFG'].map((f, i) => h(f, i * 10)).concat(h('Z', 200)), now).length, 7);
});
test('dirigeants : seulement les vrais achats et ventes récents', () => {
  const D = 86400, now = 1000 * D, t = (x, d) => ({ filerName: 'N', transactionText: x, startDate: { raw: now - d * D } });
  const l = C.insiders([t('Sale at price 1', 9), t('Bought at price 1', 3), t('Stock Gift at price 0', 1), t('Stock Award(Grant)', 1), t('Sale at price 1', 300)], now);
  eq(l.length, 2); eq(l[0].dir, 1); eq(l[1].dir, -1);
});
test('articles qui parlent vraiment des analystes', () => {
  for (const t of ['Citi relève son objectif de cours sur Airbus', "Avis d'analystes : Airbus", 'Airbus chute après une dégradation de Berenberg', 'Barclays maintient sa recommandation de surpondérer']) eq(C.aboutAnalysts(t), true);
  for (const t of ['Airbus entre dans le vif du sujet pour atteindre son objectif de livraisons', 'Airbus et Safran sous pression après une recommandation de sécurité', 'Airbus et la capacité des citoyens']) eq(C.aboutAnalysts(t), false);
});
const HEAD = 'datetime,date,account_type,category,type,asset_class,name,symbol,shares,price,amount,fee,tax,currency,original_amount,original_currency,fx_rate,description,transaction_id,counterparty_name,counterparty_iban,payment_reference,mcc_code\n';
const line = (d, cat, type, name, isin, sh, pr, am, fee, tax, id) => `${d}T10:00:00Z,${d},DEFAULT,${cat},${type},STOCK,"${name}",${isin},${sh},${pr},${am},${fee},${tax},EUR,,,,"texte, avec ""guillemets""",${id},,FR7612345,,\n`;
const AIR = 'NL0000235190', MC = 'FR0000121014';
test('import Trade Republic', () => {
  const l = C.tradeRepublic(HEAD + line('2026-01-05', 'TRADING', 'BUY', 'Airbus', AIR, '10', '200', '-2000', '-1', '-6', 'a') + line('2026-02-05', 'TRADING', 'SELL', 'Airbus', AIR, '-4', '250', '1000', '-1', '', 'b')
    + line('2026-03-05', 'CASH', 'DIVIDEND', 'Airbus', AIR, '6', '', '12', '', '-3', 'c') + line('2026-03-06', 'CASH', 'CARD_TRANSACTION', 'Café', '', '', '', '-3', '', '', 'd') + line('2026-03-07', 'TRADING', 'BUY', 'LVMH, Paris', MC, '0.5', '400', '-200', '', '', 'e'));
  eq(l.length, 4); eq(JSON.stringify(l).includes('FR7612345'), false);
  const p = C.positions(l, t => t.i), a = p.find(x => x.key === AIR), m = p.find(x => x.key === MC);
  eq(a.q, 6); eq(Math.round(a.cost * 100) / 100, 1204.2); eq(Math.round(a.real * 100) / 100, 196.2); eq(a.div, 9);
  eq(m.n, 'LVMH, Paris'); eq(m.q, 0.5); eq(m.cost, 200);
  eq(C.tradeRepublic('a,b\n1,2'), null); eq(C.tradeRepublic(''), null);
});
test('split et vente totale', () => {
  const l = C.tradeRepublic(HEAD + line('2026-01-05', 'TRADING', 'BUY', 'X', AIR, '2', '100', '-200', '', '', 'a') + line('2026-02-05', 'CORPORATE_ACTION', 'SPLIT', 'X', MC, '20', '', '', '', '', 'c') + line('2026-02-05', 'CORPORATE_ACTION', 'SPLIT', 'X', AIR, '-2', '', '', '', '', 'b'));
  const p = C.positions(l, t => t.i); eq(p.find(x => x.key === AIR).q, 0); eq(p.find(x => x.key === MC).q, 20); eq(p.find(x => x.key === MC).cost, 200);
  const s = C.positions([{ d: '1', i: 'A', n: 'A', k: 't', q: 3, cash: -30 }, { d: '2', i: 'A', n: 'A', k: 't', q: -3, cash: 45 }], t => t.i)[0];
  eq(s.q, 0); eq(s.cost, 0); eq(s.real, 15);
});
test('notifications Trade Republic', () => {
  const N = (a, b) => { const r = C.tradeNotif(a, b); return r && [r.dir, r.q, r.price, r.total, r.sure].join('|'); };
  eq(N('Airbus', "Ton ordre d'achat de 2 actions a été exécuté à 207,40 €"), '1|2|207.4|0|true');
  eq(N('Ordre exécuté', "Vente de 1,5 parts d'Airbus pour 1\u202f311,10 €"), '-1|1.5|0|1311.1|true');
  eq(N('Order executed', 'You bought 0.25 shares of NVIDIA at €126.10'), '1|0.25|126.1|0|true');
  eq(N('Verkauf ausgeführt', '3 Stück Airbus zu 200,00 €'), '-1|3|200|0|true');
  eq(N("Plan d'épargne exécuté", '50 € investis dans MSCI World'), '1|0|0|50|false');
  eq(N('Ordre exécuté', 'Airbus'), '0|0|0|0|false');
  eq(N('Airbus', 'Achat de 1,234 parts exécuté à 200 €').endsWith('false'), true);
  eq(N('Achat exécuté', '2 actions Airbus à 200 €, total 900 €').endsWith('false'), true);
  for (const [a, b] of [['Ordre annulé', "Achat de 2 actions Airbus"], ["Plan d'épargne", 'Ton plan de 50 € sera exécuté demain'], ['Airbus', '+5 % aujourd’hui'], ['Ordre créé', "Ton ordre n'est pas exécuté"]]) eq(C.tradeNotif(a, b), null);
});
test('valeur citée et import qui remplace les notifications', () => {
  const l = [{ s: 'A', n: 'Airbus SE' }, { s: 'M', n: 'MSCI World' }, { s: 'E', n: 'MSCI World ESG' }];
  eq(C.named('Achat Airbus exécuté', l).map(x => x.s).join(), 'A'); eq(C.named('Achat MSCI World ESG', l).map(x => x.s).join(), 'E'); eq(C.named('Airbusiness', l).length, 0);
  const op = (id, src, d, q) => ({ id, src, d, q, k: 't', i: 'A', cash: -q }), f = [op('a', 'tr', '2026-01-01T10:00:00Z', 1), op('b', 'tr', '2026-02-01T10:00:00Z', 2)];
  const tx = [op('x', 'tn', '2026-01-10T10:00:00Z', 5), op('y', 'tn', '2026-02-01T18:00:00Z', 2), op('z', 'tn', '2026-02-01T18:00:00Z', 2), op('w', 'tn', '2026-02-09T10:00:00Z', 2), op('m', 'me', '2026-01-10T10:00:00Z', 1)];
  eq(C.reconcile(tx, f, t => t.i).map(t => t.id).join(), 'z,w,m');
});
test('fichier avec points-virgules et devises', () => {
  eq(C.csv('a;b\r\n1;"x;y"\r\n')[0].b, 'x;y'); eq(C.fx('GBp').k, 100); eq(C.fx('EUR').fx, ''); eq(C.fx('USD').fx, 'EURUSD=X');
});
