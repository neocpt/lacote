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
  eq(q.pts.length, 2); eq(C.pct(q.p, q.prev), 10); eq(C.isOpen(q, 15), true); eq(C.pct(1, 0), null);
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
test("gain du jour d'un achat récent, gain depuis le début", () => {
  const b = [['2026-12-28', .4, 32]];
  eq(C.before(.4, 78.89, b, '2026-12-28'), 32); eq(C.before(1.4, 100, b, '2026-12-28'), 132); eq(C.before(.4, 78.89, b, '2026-12-29'), .4 * 78.89);
  eq(C.before(.2, 78.89, b, '2026-12-28'), 16); eq(C.before(2, 10, [], '2026-12-28'), 20);
  const p = C.positions([{ d: '1', i: 'A', n: 'A', k: 't', q: 4, cash: -40 }, { d: '2', i: 'A', n: 'A', k: 't', q: -2, cash: 30 }, { d: '3', i: 'A', n: 'A', k: 'v', q: 0, cash: 1 }], t => t.i)[0];
  eq([p.q, p.cost, p.paid, p.real, p.div].join(), '2,20,40,10,1');
  // Même achat lu dans une notification mais rangé ailleurs : l'import le remplace
  const f = [{ id: 'f', d: '2026-12-28T10:00:00Z', k: 't', i: 'T', q: .4014, cash: -32 }], n = (id, q) => ({ id, src: 'tn', d: '2026-12-28T10:00:09Z', k: 't', i: 'IREN', q, cash: -32 });
  eq(C.reconcile([n('x', .4014)], f, t => t.i).length, 0); eq(C.reconcile([n('x', .5)], f, t => t.i).length, 1);
});
test('compte virtuel du bot', () => {
  const p = { cash: 5000, initial_cash: 10000, positions: { A: { qty: 10, avg_price: 200 }, B: { qty: 2, avg_price: 1500 } }, history: [{ date: '2026-12-23', equity: 10000 }, { date: '2026-12-24', equity: 10050 }] };
  const o = [{ ticker: 'A', side: 'BUY', qty: 10, status: 'filled', fill_date: '2026-12-02', fill_price: 200, notes: { x: 1 } }, { ticker: 'B', side: 'BUY', qty: 2, status: 'filled', fill_date: '2026-12-10', fill_price: 1500 }, { ticker: 'C', side: 'BUY', qty: 1, status: 'pending', signal_date: '2026-12-24', ref_price: 5 }, { ticker: 'D', side: 'BUY', qty: 1, status: 'vetoed' }];
  const d = C.botData(p, o), b = C.bot(d.p, d.o, s => ({ A: 220, B: 1400 })[s] || 0);
  eq([b.value, b.gain, b.live, b.day, b.wait.length, b.done.map(x => x.ticker).join('')].join(), '10000,0,true,2026-12-24,1,BA');
  eq(b.held.map(h => h.s + h.total).join(), 'B-200,A200'); eq('notes' in d.o[0], false);
  const w = C.bot(d.p, d.o, s => s === 'A' ? 220 : 0); eq(w.live, false); eq(w.value, 10050);
  eq(C.botData({ message: 'Not Found' }, []), null); eq(C.botData(p, {}), null);
});
test('recherche : une ligne par entreprise', () => {
  const q = (symbol, longname, exchDisp, quoteType = 'EQUITY') => ({ symbol, longname, exchDisp, quoteType }), main = l => C.listings(l).filter(x => !x.extra).map(x => x.symbol).join();
  const l = [q('TTE', 'TotalEnergies SE', 'NYSE'), q('TTE.PA', 'TotalEnergies SE', 'Paris'), q('FP.VI', 'TotalEnergies SE', 'Vienna'), q('EC.PA', 'TotalEnergies EP Gabon Société Anonyme', 'Paris'), q('RZW.SG', 'TotalEnergies EP Gabon', 'Stuttgart')];
  eq(main(l), 'TTE.PA,EC.PA'); eq(C.listings(l).length, 5);
  eq(main([q('AIL.DU', 'Air Liquide SA', 'Dusseldorf'), q('AI.PA', "L'Air Liquide S.A.", 'Paris')]), 'AI.PA');
  eq(main([q('LVMUY', 'LVMH Moët Hennessy - Louis Vuitton, Société Européenne', 'OTC Markets'), q('MOH.DE', 'LVMH Moët Hennessy - Louis Vuitton, Société Européenne', 'XETRA')]), 'MOH.DE');
  eq(main([q('IWDA.AS', 'iShares Core MSCI World', 'Amsterdam', 'ETF'), q('EUNL.DE', 'iShares Core MSCI World', 'XETRA', 'ETF'), q('URTH', 'iShares MSCI World ETF', 'NYSEArca', 'ETF')]), 'IWDA.AS,URTH');
});
test('achat incomplet, vente, bonus : ce qui est ajouté tout seul', () => {
  const N = C.tradeNotif, F = (a, b, now, held = 0) => { const f = C.fill(N(a, b), now, held); return f && [f.q, f.amount, f.est].join('|'); };
  eq(F('Boeing', 'Ton achat de 19 € a été exécuté', 152), '0.125|19|true'); eq(F('Boeing', "Ton ordre d'achat de 0,125 action a été exécuté à 152,00 €", 151), '0.125|19|false');
  // Prix loin du cours, cours inconnu, texte vague : rien n'est ajouté
  eq(F('Boeing', "Ton ordre d'achat de 0,125 action a été exécuté à 152,00 €", 100), null); eq(F('Boeing', 'Ton achat de 19 € a été exécuté', 0), null); eq(F('Ordre exécuté', 'Boeing', 152), null);
  eq(F('IREN', 'Ta vente de 68 € a été exécutée', 13.5, 5), '5|68|true'); eq(F('IREN', 'Ta vente de 68 € a été exécutée', 13.5), null); eq(F('IREN', 'Vente de 6 actions exécutée à 13,50 €', 13.5, 5), null);
  const b = N('Ton bonus est arrivé', 'Tu as reçu 20 € de Meta'); eq([b.free, b.dir, b.total, b.clear].join('|'), 'true|1|20|true'); eq(C.guess('Bonus reçu', 'Tu as reçu 20 € de Meta'), 'Meta');
  eq(N('Conserve ton bonus', 'Fais 3 investissements avant le 3 janvier'), null); eq(N('Airbus', "Ton ordre d'achat de 2 actions a été exécuté à 207,40 €").free, false);
  // Une action offerte ne sort pas des espèces
  const at = '2026-12-29T15:00:00Z', c = { flows: [], marks: [[Date.parse('2026-12-29T14:00:00Z'), 50]], to: 0 }, t = { k: 't', d: at, src: 'tn', q: 1, cash: -20 };
  eq(C.balance(c, [t]).at(Date.parse(at) + 1), 30); eq(C.balance(c, [{ ...t, free: 1 }]).at(Date.parse(at) + 1), 50);
});
test('notification déjà couverte par le fichier importé', () => {
  const at = Date.parse('2026-12-29T15:00:00Z'), l = [{ src: 'tr', k: 't', d: '2026-12-29T14:59:50Z', q: .125, cash: -20 }], I = (t, r) => C.imported(t, { dir: 1, q: 0, total: 0, ...r }, l);
  eq([I(at, { q: .125 }), I(at, { total: 19 }), I(at, { total: 40 }), I(at, { dir: -1, q: .125 }), I(at + 36e5, { q: .125 }), I(at, {})].join(), 'true,true,false,false,false,false');
});
test('nom de la valeur dans une notification', () => {
  eq(C.guess('Ordre exécuté', "Achat de 0,4014 action TotalEnergies à 79,72 €"), 'TotalEnergies'); eq(C.guess('Airbus', "Ton ordre d'achat de 2 actions a été exécuté à 207,40 €"), 'Airbus');
  eq(C.guess('Order executed', 'You bought 0.25 shares of NVIDIA at €126.10'), 'NVIDIA'); eq(C.guess('Ordre exécuté', "Ton ordre d'achat de 5 actions a été exécuté à 13,20 €"), '');
  eq(C.guess("Plan d'épargne exécuté", '50 € investis dans MSCI World'), 'MSCI World');
  // « Total » dans TotalEnergies n'est pas le mot « total »
  const r = C.tradeNotif('Ordre exécuté', 'Achat de 0,4014 action TotalEnergies à 79,72 €'); eq([r.q, r.price, r.total, r.sure].join('|'), '0.4014|79.72|0|true');
  eq(C.far(79.72, 12.7), true); eq(C.far(79.72, 79.66), false); eq(C.far(79.72, 0), false);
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
const near = (a, b, m) => eq(Math.abs(a - b) < 1e-6, true, `${m || ''} ${a} au lieu de ${b}`), H = (c, ...p) => ({ c, pts: p.map((x, i) => [`2026-01-0${i + 1}T23:59`, x]), splits: [] });
const T = (d, s, q, cash, k = 't') => ({ id: d + s + q + k, d: `2026-01-0${d}T10:00:00Z`, s, n: s, i: '', src: 'tr', k, q, cash }), K = t => t.s;
test('courbe : achat, vente, dividende et devise', () => {
  const h = { A: H('EUR', 10, 12, 12, 15), U: H('USD', 20, 20, 22, 22), 'EURUSD=X': H('USD', 2, 2, 2, 1), W: H('EUR', 100, 100, 110, 110) };
  const tx = [T(1, 'A', 10, -101), T(2, 'U', 4, -40), T(3, 'A', -5, 60), T(4, 'A', 0, 3, 'v'), T(2, 'inconnu', 1, -50)], r = C.curve(tx, K, h, 'W');
  eq(r.length, 4); eq(r.map(x => x.v).join(), '100,160,104,163'); near(r[0].gain, -1); near(r[1].gain, 19);
  near(r[3].cost, 90.5); near(r[3].gain, 163 + 3 - 81);
  // Même gain que le total affiché en haut du portefeuille : latent + déjà revendu + dividendes
  const p = C.positions(tx.filter(t => t.s !== 'inconnu'), K); near(r[3].gain, r[3].v - p.reduce((x, y) => x + y.cost, 0) + p.reduce((x, y) => x + y.real + y.div, 0));
  eq(C.curve([], K, h, 'W').length, 0); eq(C.curve(tx, K, { A: h.A }, 'W').length, 0);
});
test("prix d'une part depuis l'achat", () => {
  const W = H('EUR', 1, 1, 1, 1), f = (tx, h) => C.since(C.curve(tx, K, { W, ...h }, 'W')), p = r => r.map(x => x.p).join();
  // Deux achats et une vente partielle : la courbe suit le cours, pas la quantité ; chaque achat est marqué
  let r = f([T(2, 'A', 10, -101), T(3, 'A', 5, -60), T(4, 'A', -3, 45)], { A: H('EUR', 9, 10, 12, 15) });
  eq(p(r), '10.1,12,15'); eq(r.map(x => x.buy).join(), 'true,true,false'); eq(r[0].d, '2026-01-02T23:59');
  eq(p(f([T(1, 'U', 4, -40)], { U: H('USD', 20, 20, 22, 22), 'EURUSD=X': H('USD', 2, 2, 2, 1) })), '10,10,11,22');
  // Tout revendu puis racheté : on repart du rachat. Tout vendu : rien à tracer
  eq(p(f([T(1, 'A', 1, -9), T(2, 'A', -1, 10), T(3, 'A', 2, -24)], { A: H('EUR', 9, 10, 12, 15) })), '12,15');
  eq(f([T(1, 'A', 1, -9), T(2, 'A', -1, 10)], { A: H('EUR', 9, 10, 12, 15) }).length, 0);
  // Split : aucun saut
  eq(p(f([T(1, 'A', 2, -200), T(4, 'A', -2, 0, 'c'), T(4, 'A', 20, 0, 'c')], { A: { ...H('EUR', 10, 10, 10, 11), splits: [['2026-01-03', 10]] } })), '10,10,10,11');
});
test("comparaison à l'ETF", () => {
  const h = { A: H('EUR', 10, 10, 20, 20), W: H('EUR', 100, 110, 110, 121) };
  let v = C.versus(C.curve([T(1, 'A', 10, -100), T(3, 'A', -5, 100)], K, h, 'W'), 0);
  near(v[1].etf, 10); near(v[1].me, 0); near(v[2].me, 100); near(v[2].etf, 10); near(v[3].etf, 15.5);
  v = C.versus(C.curve([T(1, 'A', 10, -100)], K, h, 'W'), 1); near(v[0].me, 0); near(v[0].etf, 0); near(v[2].me, 100); near(v[2].etf, 10);
  // Tout vendu : le gain de l'ETF ne bouge plus
  v = C.versus(C.curve([T(1, 'A', 10, -100), T(2, 'A', -10, 100)], K, h, 'W'), 0); eq(v.length, 4); near(v[1].etf, 10); near(v[3].etf, 10); near(v[3].me, 0);
  // Portefeuille égal à l'ETF : aucun écart
  v = C.versus(C.curve([T(1, 'W', 1, -100), T(3, 'W', 2, -220), T(4, 'W', -1, 121)], K, h, 'W'), 0); for (const x of v) near(x.me, x.etf);
});
test('courbe : split et transfert de titres', () => {
  const h = { A: { ...H('EUR', 10, 10, 10, 11), splits: [['2026-01-03', 10]] }, W: H('EUR', 1, 1, 1, 1) };
  // Le courtier passe le split un jour après Yahoo : aucun saut
  let r = C.curve([T(1, 'A', 2, -200), T(4, 'A', -2, 0, 'c'), T(4, 'A', 20, 0, 'c')], K, h, 'W');
  eq(r.map(x => x.v).join(), '200,200,200,220'); near(r[3].gain, 20); eq(r[3].flow, 0);
  r = C.curve([T(1, 'A', 2, -20), T(2, 'A', 3, 0, 'c')], K, { A: H('EUR', 10, 10, 10, 11), W: h.W }, 'W');
  eq(r.map(x => x.v).join(), '20,50,50,55'); near(r[2].gain, 0); near(r[3].gain, 5);
});
test("courbe au quart d'heure : un achat récent suit le cours", () => {
  const p = l => l.map(([h, x]) => ['2026-01-02T' + h, x]), day = [['2025-12-31', 9], ['2026-01-01', 10], ['2026-01-02', 99]], now = '2026-01-02T16:00';
  const A = C.blend(day, p([['14:45', 11], ['15:00', 13], ['15:15', 12], ['15:30', 15]]), '2026-01-02', now, 16);
  eq(A.map(x => x[1]).join(), '9,10,11,13,12,15,16'); eq(A.at(-1)[0], now);
  eq(C.blend(day, [], '2026-01-02', now, null).map(x => x[1]).join(), '9,10,10'); eq(C.blend([], [], 'x', now, null).length, 0);
  // Bourse de l'ETF ouverte plus tôt : pas de points plats pour une action américaine (own), mais l'ETF bouge bien
  const h = { A: { c: 'EUR', pts: A, splits: [] }, W: { c: 'EUR', pts: C.blend(day, p([['09:00', 1], ['10:00', 2], ['15:00', 4]]), '2026-01-02', now, 4), splits: [] } };
  const buy = d => ({ id: d, d, s: 'A', n: 'A', i: '', src: 'tn', k: 't', q: 2, cash: -22 });
  let r = C.curve([buy('2026-01-02T14:50:00.000Z')], K, h, 'W', '2026-01-02', now);
  eq(r.map(x => x.v).join(), '22,26,24,30,32'); near(r.at(-1).gain, 10);
  r = C.curve([buy('2026-01-01T12:00:00Z')], K, h, 'W', '2026-01-02', now); eq(r.filter(x => x.own).map(x => x.v).join(), '20,22,26,24,30,32'); eq(r[0].d, '2026-01-01T23:59'); eq(r.map(x => x.etf).join(), '10,1,2,2,4,4,4,4');
  r = C.curve([buy('2026-01-02T18:00:00Z')], K, h, 'W', '2026-01-02', now); eq(r.length, 1); eq(r[0].d, now);
  eq(C.fine({ timestamp: [0, 900, 1800], indicators: { quote: [{ close: [1, null, 3] }] } }, 2e6).map(x => x.join('=')).join(), '1970-01-01T00:15=1,1970-01-01T00:33=3');
});
test('historique Yahoo daté au bon jour', () => {
  const s = x => Date.parse(x) / 1e3, h = C.history({ meta: { currency: 'USD', gmtoffset: 0 }, timestamp: [s('2026-06-07T23:00:00Z'), s('2026-12-22T00:00:00Z'), s('2026-12-23T00:00:00Z')], indicators: { quote: [{ close: [1, 2, null] }] }, events: { splits: { a: { date: s('2026-12-22T14:30:00Z'), numerator: 10, denominator: 1 } } } });
  eq(JSON.stringify(h), '{"c":"USD","pts":[["2026-06-08",1],["2026-12-22",2]],"splits":[["2026-12-22",10]]}');
});
test('sauvegarde relue, fichiers abîmés refusés', () => {
  const data = { watch: [{ s: 'A', n: 'A' }], alerts: [], saved: [], tx: [T(1, 'A', 1, -1)], conf: { off: [], feeds: [] }, symOf: {}, alias: {}, txTime: 0 }, f = x => JSON.stringify({ app: 'La Cote', v: 1, t: 5, data: { ...data, ...x } });
  eq(C.backup(f()).data.tx.length, 1);
  for (const x of [{ tx: 3 }, { tx: [{}] }, { tx: [{ ...data.tx[0], q: null }] }, { watch: null }, { conf: {} }, { saved: [{ url: 'javascript:1', title: '' }] }, { conf: { off: [], feeds: [{ id: 'a', n: 'a', u: 'http://a' }] } }]) eq(C.backup(f(x)), null);
  eq(C.backup(f({ cash: { flows: [[1, 2]], marks: [], to: 1 } })).data.cash.flows[0][1], 2); eq(C.backup(f({ cash: { flows: [['x', 2]], marks: [], to: 1 } })), null);
  eq(C.backup('{}'), null); eq(C.backup('null'), null); eq(C.backup(f().slice(0, -5)), null); eq(C.backup(HEAD), null);
});
test('marché ouvert ou fermé', () => {
  const s = 1798444800, e = 1798475400, q = { start: s, end: e, t: s + 600, type: 'EQUITY' };
  eq(C.isOpen(q, s - 1), false); eq(C.isOpen(q, s + 7200), true);
  eq(C.isOpen(q, e + 600), true); eq(C.isOpen(q, e + 1200), false);           // enchère de clôture, puis vraiment fermé
  eq(C.isOpen({ ...q, t: s - 60000 }, s + 600), true);                        // premier échange pas encore reçu
  eq(C.isOpen({ ...q, t: s - 60000 }, s + 7200), false);                      // jour férié
  eq(C.isOpen({ ...q, type: 'CRYPTOCURRENCY' }, e + 90000), true); eq(C.isOpen(null, s), false);
});
test("la courbe depuis l'achat part du prix payé", () => {
  const W = H('EUR', 1, 1, 1, 1), f = tx => C.since(C.curve(tx, K, { W, A: H('EUR', 9, 10, 12, 15) }, 'W')), pc = r => r.map(x => C.pct(x.p, x.avg).toFixed(2)).join();
  // 1 € de frais sur 10 € : 0 % à l'achat, puis le vrai gain
  let r = f([T(2, 'A', 1, -11)]); eq(r[0].p, 11); eq(pc(r), '0.00,9.09,36.36');
  // Deuxième achat : le prix moyen change, le départ reste à 0 %
  r = f([T(2, 'A', 1, -11), T(3, 'A', 1, -13)]); eq(r.map(x => x.avg).join(), '11,12,12'); eq(pc(r), '0.00,0.00,25.00');
});
test('frais et taxe des achats lus dans les notifications', () => {
  const c = (...a) => { const x = C.costs(...a); return x.fee + '|' + x.tax; };
  eq(c('Achat exécuté', null, 1, 50, 'MC.PA', 'EQUITY'), '1|0.2'); eq(c('', null, 1, 50, 'AIR.PA', 'EQUITY'), '1|0'); eq(c('', null, 1, 50, 'CW8.PA', 'ETF'), '1|0');
  eq(c('', null, -1, 50, 'MC.PA', 'EQUITY'), '1|0'); eq(c("Plan d'épargne exécuté", null, 1, 50, 'NVDA', 'EQUITY'), '0|0');
  eq(c('', { q: 2, price: 10, total: 21 }, 1, 21, 'NVDA', 'EQUITY'), '0|0'); eq(c('', { q: 2, price: 10, total: 20 }, 1, 20, 'NVDA', 'EQUITY'), '1|0');
  eq(C.paid(1, 50, { fee: 1, tax: .2 }), -51.2); eq(C.paid(-1, 50, { fee: 1, tax: 0 }), 49);
});
test('anciens achats sans frais corrigés une seule fois', () => {
  const op = (o) => ({ src: 'tn', k: 't', d: '2026-12-28T10:00:00Z', s: 'MC.PA', n: 'LVMH', q: .1, cash: -50, ...o }), type = s => s && 'EQUITY';
  const l = [op({}), op({ src: 'tr' }), op({ src: 'me' }), op({ d: '2026-12-20T10:00:00Z' }), op({ m: ['Ordre exécuté', 'Achat de 0,1 action LVMH à 500 €'] }), op({ cash: -51.2, m: ['Ordre exécuté', 'Achat de 0,1 action LVMH à 500 €'] })];
  eq(C.addCosts(l, () => '').length, 0); eq(l[0].cash, -50);                    // cours pas encore connu : rien ne change
  eq(C.addCosts(l, type).length, 2); eq(l.map(t => t.cash).join(), '-51.2,-50,-50,-50,-51.2,-51.2');
  eq(C.addCosts(l, type).length, 0); eq(l[0].cash, -51.2);
});
test("prix d'achat et cours comme Trade Republic", () => {
  const near = (a, b, e = .005) => eq(Math.abs(a - b) < e, true, a + ' au lieu de ' + b);
  const tx = [{ id: 'a', d: '2026-12-21T12:00:00Z', s: 'A', n: 'A', src: 'me', k: 't', q: 4, cash: -101 }, { id: 'b', d: '2026-12-28T10:00:00Z', s: 'B', n: 'B', src: 'tn', k: 't', q: .5, cash: -51.2, fee: 1, tax: .2 }];
  eq(C.addFees(tx), 1); eq(C.addFees(tx), 0); eq(tx[0].cash, -101);
  const [a, b] = C.positions(C.noFees(tx), t => t.s); near(a.cost, 100); near(b.cost, 50); near(C.positions(C.noFees(tx, true), t => t.s)[1].cost, 51); eq(tx[1].cash, -51.2);
  // Plan d'épargne (sans frais) et vente : rien à enlever
  const t = { k: 't', q: 1, cash: -50, fee: 0, tax: 0 }; eq(C.noFees([t])[0], t); eq(C.noFees([{ k: 't', q: -1, cash: 49, fee: 1, tax: 0 }])[0].cash, 50);
  // 15:40 à Berlin = 14:40 UTC en hiver, 13:40 en été
  const R = (d, l) => ({ info: { plotlines: [{ id: 'previousDay', value: 13 }] }, series: { intraday: { data: l.map(([h, p]) => [Date.parse(d + 'T' + h + ':00Z'), p]) } } });
  const x = C.exchange(R('2026-12-29', [['08:12', 13.2], ['08:14', 13.3], ['15:40', 13.26]])), T = s => Date.parse(s) / 1e3;
  eq(x.t, T('2026-12-29T14:40Z')); eq(C.exchange(R('2026-07-01', [['15:40', 1]])).t, T('2026-07-01T13:40Z')); eq(x.pts.length, 2); eq(x.pts[0][1], 13.3); eq(C.exchange({}), null);
  const q = { p: 14, prev: 13.5, c: 'USD', t: T('2026-12-28T21:00Z'), type: 'EQUITY', start: 0, end: 0 }, y = C.onExchange(q, x, 1.067);
  near(y.p / 1.067, 13.26); near(C.pct(y.p, y.prev), 2);
  eq(C.isOpen(y, T('2026-12-29T21:50Z')), true); eq(C.isOpen(y, T('2026-12-29T22:01Z')), false);
  // Trop vieux, trop loin, ou pas encore de taux de change : cours habituel
  for (const [a, l, r] of [[{ ...q, t: x.t + 7200 }, x, 1.067], [{ ...q, p: 25 }, x, 1.067], [q, x, undefined], [q, { id: 0 }, 1.067]]) eq(C.onExchange(a, l, r), a);
  const h = C.withExchange({ c: 'USD', pts: [['2026-12-24T23:59', 13], ['2026-12-28T21:00', 14]] }, [['2026-12-24T23:59', 1.3], ['2026-12-28T00:00', 1.4]], x, '2026-12-29T14:41');
  eq(h.c, 'EUR'); eq(h.pts.map(p => p[0].slice(5) + '=' + p[1].toFixed(2)).join(), '12-24T23:59=10.00,12-28T21:00=10.00,12-28T22:59=13.00,12-29T07:14=13.30,12-29T14:40=13.26,12-29T14:41=13.26');
});
test('frais compris dans le montant : retrouvés quelle que soit la provenance', () => {
  const op = o => ({ k: 't', d: '2026-12-21T12:00:00Z', s: 'A', n: 'A', q: 4, cash: -101, ...o }), base = (o, once) => { const l = [op(o)]; C.addFees(l, once); eq(l[0].cash, -101); return C.positions(C.noFees(l), t => t.s)[0].cost; };
  for (const src of ['me', 'tr', 'tn']) { eq(base({ src }), 100); eq(base({ src, fee: 0, tax: 0 }, true), 100); eq(base({ src, fee: 0, tax: 0 }), 101); eq(base({ src, fee: 1, tax: 0 }, true), 100); }
  eq(base({ src: 'tr', q: .4 }), 101); eq(base({ src: 'tn', q: .4, fee: 1, tax: .2 }, true).toFixed(2), '99.80');
});
test('espèces : fichier, solde écrit à la main, achats récents', () => {
  const H = 'datetime,date,category,type,symbol,shares,price,amount,fee,tax', ms = s => Date.parse(s), none = { flows: [], marks: [], to: 0 };
  const c = C.cashFlows([H, '2026-02-01T10:00:00Z,,CASH,CUSTOMER_INBOUND,,,,500.00,,', '2026-02-02T10:00:00Z,,TRADING,BUY,FR0000120271,1,100,-100.00,-1.00,-0.40', '2026-02-03T10:00:00Z,,CASH,CARD_TRANSACTION,,,,-8.60,,'].join('\n'));
  eq(C.cashFlows('a,b\n1,2'), null); eq(C.balance(none, []), null);
  const f = C.addFlows(none, c), tr = { k: 't', src: 'tr', d: '2026-02-02T10:00:00Z', cash: -101.4 }, tn = { k: 't', src: 'tn', d: '2026-02-05T10:00:00Z', cash: -51 };
  let b = C.balance(f, [tr, tn]); eq(b.start, ms('2026-02-01T10:00:00Z'));
  eq(['01T12', '02T12', '03T12', '04T12', '05T12'].map(d => b.at(ms(`2026-02-${d}:00Z`))).join(), '500,398.6,390,390,339');
  // Même fichier importé deux fois : rien n'est compté deux fois
  eq(C.balance(C.addFlows(f, c), [tr]).at(ms('2026-02-04T00:00Z')), 390);
  // Un solde écrit fait foi : la suite part de lui, le passé remonte à partir de lui
  b = C.balance({ ...f, marks: [[ms('2026-02-04T00:00Z'), 400]] }, [tr, tn]); eq(b.at(ms('2026-02-05T12:00Z')), 349); eq(b.at(ms('2026-02-01T12:00Z')), 510);
  // Sans fichier : départ au premier solde écrit
  b = C.balance({ ...none, marks: [[ms('2026-02-04T00:00Z'), 0]] }, [tn]); eq(b.start, ms('2026-02-04T00:00Z')); eq(b.at(ms('2026-02-05T12:00Z')), -51);
});
test('import : un achat noté à la main et présent dans le fichier ne compte qu\'une fois', () => {
  const K = t => t.s || t.i, op = o => ({ k: 't', d: '2026-12-21T12:00:00Z', s: 'A', n: 'A', q: 4, cash: -101, src: 'me', ...o }), file = [op({ src: 'tr', d: '2026-12-21T15:30:00Z' })], left = l => C.reconcile(l, file, K).length;
  eq(left([op({})]), 0); eq(left([op({}), op({})]), 1);                                   // deux achats notés, un seul dans le fichier
  for (const x of [{ q: 3, cash: -76 }, { s: 'B' }, { d: '2026-11-21T12:00:00Z' }, { cash: -150 }, { q: -4, cash: 101 }]) eq(left([op(x)]), 1);
});
