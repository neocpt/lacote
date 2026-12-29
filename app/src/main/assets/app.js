'use strict';
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------- Pont Android (ou navigateur pour les essais sur PC) ---------- */
const N = window.Native, waiting = {};
let netId = 0;
window.onNet = (id, ok, body) => { const w = waiting[id]; delete waiting[id]; if (w) ok ? w[0](body) : w[1](new Error(body)); };
const get = url => N ? new Promise((ok, ko) => { waiting[++netId] = [ok, ko]; N.fetch(netId, url); })
  : fetch('/proxy?url=' + encodeURIComponent(url)).then(r => r.ok ? r.text() : Promise.reject(new Error('HTTP ' + r.status)));
const getCrumb = url => N ? new Promise((ok, ko) => { waiting[++netId] = [ok, ko]; N.fetchCrumb(netId, url); })
  : fetch('/proxy?crumb=1&url=' + encodeURIComponent(url)).then(r => r.ok ? r.text() : Promise.reject(new Error('HTTP ' + r.status)));
const load = (k, d) => { try { const v = N ? N.load(k) : localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } };
const save = (k, v) => { const s = JSON.stringify(v); try { N ? N.save(k, s) : localStorage.setItem(k, s); } catch { toast('Enregistrement impossible'); } };

/* ---------- Données de base ---------- */
const GROUPS = [
  ['Europe', [['^FCHI', 'CAC 40'], ['^STOXX50E', 'Euro Stoxx 50'], ['^GDAXI', 'DAX (Francfort)'], ['^FTSE', 'FTSE 100 (Londres)'], ['FTSEMIB.MI', 'FTSE MIB (Milan)'], ['^IBEX', 'IBEX 35 (Madrid)']]],
  ['États-Unis', [['^GSPC', 'S&P 500'], ['^IXIC', 'Nasdaq'], ['^DJI', 'Dow Jones'], ['^VIX', 'VIX (volatilité)']]],
  ['Asie', [['^N225', 'Nikkei (Tokyo)'], ['^HSI', 'Hang Seng (Hong Kong)'], ['000001.SS', 'Shanghai Composite']]],
  ['Devises', [['EURUSD=X', 'Euro / Dollar'], ['EURGBP=X', 'Euro / Livre'], ['EURCHF=X', 'Euro / Franc suisse'], ['EURJPY=X', 'Euro / Yen']]],
  ['Matières premières', [['GC=F', 'Or'], ['SI=F', 'Argent'], ['BZ=F', 'Pétrole Brent'], ['NG=F', 'Gaz naturel (US)'], ['HG=F', 'Cuivre']]],
  ['Crypto', [['BTC-EUR', 'Bitcoin'], ['ETH-EUR', 'Ethereum']]]
];
const NAMES = Object.fromEntries(GROUPS.flatMap(g => g[1]));
const IDEAS = [['MC.PA', 'LVMH'], ['AIR.PA', 'Airbus'], ['TTE.PA', 'TotalEnergies'], ['OR.PA', "L'Oréal"], ['BNP.PA', 'BNP Paribas'], ['NVDA', 'Nvidia'], ['AAPL', 'Apple'], ['MSFT', 'Microsoft']];
const gnews = q => 'https://news.google.com/rss/search?hl=fr&gl=FR&ceid=FR:fr&q=' + encodeURIComponent(q);
const SOURCES = [
  ['bfm', 'BFM Business', 'https://www.bfmtv.com/rss/economie/'],
  ['echos', 'Les Echos', gnews('site:lesechos.fr bourse when:3d')],
  ['bourso', 'Boursorama', gnews('site:boursorama.com when:2d')],
  ['zone', 'Zonebourse', gnews('site:zonebourse.com when:2d')],
  ['inv', 'Investing.com', 'https://fr.investing.com/rss/news_25.rss'],
  ['tribune', 'La Tribune', 'https://www.latribune.fr/rss/rubriques/bourse.html'],
  ['monde', 'Le Monde', 'https://www.lemonde.fr/economie/rss_full.xml'],
  ['figaro', 'Le Figaro', 'https://www.lefigaro.fr/rss/figaro_economie.xml'],
  ['info', 'franceinfo', 'https://www.francetvinfo.fr/economie.rss'],
  ['cnbc', 'CNBC (anglais)', 'https://www.cnbc.com/id/100003114/device/rss/rss.html']
];

let watch = load('watch', []), saved = load('saved', []), alerts = load('alerts', []), read = load('read', []);
let conf = { off: ['cnbc'], feeds: [], hero: '^FCHI', sort: 'mine', hide: false, remind: true, wr: 'all', wm: 'v', ...load('conf', {}) };
let Q = load('quotes', {}), news = load('news', { t: 0, list: [] });
let alias = load('alias', {}), todo = [];
let tx = load('tx', []), symOf = load('symOf', {}), pending = null;
let tab = 'markets', filter = 'all', shown = 40, mine = { t: 0, list: [] }, newsFail = [], sheet = null, quoteTime = load('quoteTime', 0), offline = false;
const sources = () => SOURCES.concat(conf.feeds.map(f => [f.id, f.n, f.u]));
const activeSources = () => sources().filter(s => !conf.off.includes(s[0]));
const nameOf = s => NAMES[s] || watch.find(w => w.s === s)?.n || Q[s]?.n || s;

/* ---------- Mise en forme ---------- */
const nf = (x, d) => x.toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d });
const price = x => x == null ? '–' : nf(x, Math.abs(x) < 10 ? 4 : 2);
const signed = (x, d = 2) => (x > 0 ? '+' : x < 0 ? '−' : '') + nf(Math.abs(x), d);
const cls = x => x > 0 ? 'up' : x < 0 ? 'down' : '';
const unit = c => ({ EUR: '€', USD: '$', GBP: '£', JPY: '¥', GBp: 'pence' }[c] || c);
const hm = t => new Date(t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
const day = (t, o = { day: 'numeric', month: 'short' }) => new Date(t).toLocaleDateString('fr-FR', o);
// L'année n'est écrite que si ce n'est pas celle en cours
const dayYear = t => new Date(t).getFullYear() === new Date().getFullYear() ? undefined : { day: 'numeric', month: 'short', year: 'numeric' };
const sameDay = t => new Date(t).toDateString() === new Date().toDateString();
const ago = t => {
  if (!t) return '';
  const m = Math.round((Date.now() - t) / 6e4);
  return m < 1 ? "à l'instant" : m < 60 ? `il y a ${m} min` : m < 1440 ? `il y a ${Math.round(m / 60)} h` : day(t);
};
const isShut = q => !!q?.t && !Core.isOpen(q, Date.now() / 1e3);
const allShut = (l, of = s => Q[s]) => l.length > 0 && l.every(s => isShut(of(s)));
function status(q) {
  if (!q || !q.t) return '';
  const at = sameDay(q.t * 1e3) ? hm(q.t * 1e3) : day(q.t * 1e3);
  return isShut(q) ? `<span class="shut">Fermé</span> ${at}` : 'Ouvert, ' + at;
}
function path(pts, w, h, pad, q) {
  if (pts.length < 2) return '';
  const v = pts.map(p => p[1]).concat(q?.prev ?? []), lo = Math.min(...v), k = (Math.max(...v) - lo) || 1;
  const Y = x => pad + (h - 2 * pad) * (1 - (x - lo) / k);
  const line = pts.map((p, i) => (i ? 'L' : 'M') + (i / (pts.length - 1) * w).toFixed(1) + ' ' + Y(p[1]).toFixed(1)).join('');
  const base = q?.prev != null ? `<path d="M0 ${Y(q.prev).toFixed(1)}H${w}" stroke="var(--mute)" stroke-width="1" stroke-dasharray="2 4" opacity=".7" vector-effect="non-scaling-stroke"/>` : '';
  return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true" class="${cls(q.p - q.prev)}">${base}<path d="${line}" vector-effect="non-scaling-stroke"/></svg>`;
}

/* ---------- Cours ---------- */
async function fetchQuotes(symbols) {
  const list = [...new Set(symbols)], jobs = [];
  for (let i = 0; i < list.length; i += 20) jobs.push(
    get('https://query1.finance.yahoo.com/v7/finance/spark?range=1d&interval=15m&symbols=' + encodeURIComponent(list.slice(i, i + 20).join(',')))
      .then(t => { for (const r of JSON.parse(t).spark?.result || []) if (r.response?.[0]?.meta) Q[r.symbol] = Core.quote(r.symbol, r.response[0]); }));
  const res = await Promise.allSettled(jobs);
  offline = res.some(r => r.status === 'rejected');
  if (res.some(r => r.status === 'fulfilled')) {
    if (!offline) { quoteTime = Date.now(); save('quoteTime', quoteTime); }
    const keep = new Set([...Object.keys(NAMES), ...watch.map(w => w.s), ...alerts.map(a => a.s), ...walletSymbols(), ETF]);
    save('quotes', Object.fromEntries(Object.entries(Q).filter(([k]) => keep.has(k))));
  }
}
/* Actions détenues : cours de LS Exchange, la bourse de Trade Republic. { symbole: { id, p, prev, t, pts… } } en euros */
const LSX = 'https://www.ls-tc.de/_rpc/json/';
let L = load('ls', {});
async function fetchExchange() {
  const held = Core.positions(tx, keyOf).filter(p => p.q > 0 && Q[p.key] && Q[p.key].type !== 'CRYPTOCURRENCY');
  await Promise.allSettled(held.map(async p => {
    const old = L[p.key];
    // Valeur introuvable chez eux : nouvel essai le lendemain
    if (!old?.id && old && Date.now() - old.at < 864e5) return;
    let id = old?.id;
    if (!id) {
      const isin = p.i || await findIsin(p.key, p.n);
      id = isin && JSON.parse(await get(LSX + '.lstc/instrument/search/main?localeId=2&q=' + isin)).find(x => x.isin === isin)?.instrumentId || 0;
      L[p.key] = { id, at: Date.now() };
      if (!id) return;
    }
    const x = Core.exchange(JSON.parse(await get(`${LSX}instrument/chart/dataForInstrument?instrumentId=${id}&marketId=1&quotetype=mid&series=intraday&localeId=2`)));
    if (x) L[p.key] = { id, ...x };
  }));
  L = Object.fromEntries(Object.entries(L).filter(([k]) => held.some(p => p.key === k)));
  save('ls', L);
}
// Cours d'une action détenue, comme sur Trade Republic
function live(s) { const q = Q[s], f = q && Core.fx(q.c).fx; return q && Core.onExchange(q, L[s], f ? Q[f]?.p : 1); }
/* ---------- Portefeuille ---------- */
const ETF = 'EUNL.DE'; // iShares Core MSCI World, en euros
const keyOf = t => t.s || symOf[t.i]?.s || t.i;
const localDay = t => new Date(t).toLocaleDateString('sv');
// Achats récents d'une valeur : [jour, parts, coût]
const lastBuys = s => Core.noFees(tx).filter(t => t.k === 't' && t.q > 0 && Date.parse(t.d) > Date.now() - 6048e5 && keyOf(t) === s).map(t => [localDay(Date.parse(t.d)), t.q, -t.cash]);
// Positions avec leur valeur en euros au dernier cours connu ; only : valeurs à garder
function wallet(only) {
  const costs = l => Object.fromEntries(Core.positions(l, keyOf).map(p => [p.key, p.cost])), spent = costs(tx), untaxed = costs(Core.noFees(tx, true));
  const all = Core.positions(Core.noFees(tx), keyOf).filter(p => !only?.size || only.has(p.key)), held = all.filter(p => p.q > 0).map(p => {
    const q = live(p.key), f = q && Core.fx(q.c), rate = f && (f.fx ? Q[f.fx]?.p : 1), one = q?.p != null && rate ? 1 / rate / f.k : null;
    const value = one == null ? null : p.q * q.p * one, before = one == null ? null : Core.before(p.q, (q.prev ?? q.p) * one, lastBuys(p.key), localDay(q.t ? q.t * 1e3 : Date.now()));
    const gain = value == null || p.cost <= 0 ? null : value - p.cost;
    return { ...p, value, before, gain, fees: spent[p.key] - p.cost, tax: spent[p.key] - untaxed[p.key], total: gain == null ? null : gain + p.real + p.div };
  }).sort((a, b) => (b.value ?? -1) - (a.value ?? -1));
  const sum = (l, k) => l.reduce((x, p) => x + p[k], 0), ok = held.filter(p => p.value != null), paid = ok.filter(p => p.gain != null);
  // Vendu : l'argent vraiment gagné, avec les frais d'achat et de vente
  const net = Core.positions(tx, keyOf).filter(p => !only?.size || only.has(p.key)), sold = net.filter(p => !p.q && p.paid > 0).map(p => ({ ...p, total: p.real + p.div }));
  return { held, sold, value: sum(ok, 'value'), before: sum(ok, 'before'), cost: sum(paid, 'cost'), gain: sum(paid, 'gain'), fees: sum(paid, 'fees'), tax: sum(paid, 'tax'), real: sum(all, 'real'), realNet: sum(net, 'real'), div: sum(all, 'div'), missing: held.length - ok.length };
}
const walletSymbols = () => {
  const s = [...new Set(tx.map(keyOf))].filter(k => !/^[A-Z]{2}[A-Z0-9]{9}\d$/.test(k));
  return s.concat(s.map(k => Q[k] && Core.fx(Q[k].c).fx).filter(Boolean));
};
const allSymbols = () => [...(who === 'bot' ? botSymbols() : []), ...Object.keys(NAMES), ...watch.map(w => w.s), ...alerts.map(a => a.s), ...walletSymbols(), ...(tx.length ? [ETF] : [])];
// Tout ce dont les widgets et les rappels ont besoin quand l'appli est fermée ("track" en dernier)
function share() {
  const held = wallet().held.filter(p => Q[p.key]);
  save('pos', held.map(p => ({ s: p.key, q: p.q, cost: p.cost, buys: lastBuys(p.key), ...Core.fx(Q[p.key].c) })));
  const names = new Map([...watch.map(w => [w.s, w.n]), ...held.map(p => [p.key, p.n])]);
  const fx = held.map(p => Core.fx(Q[p.key].c).fx).filter(Boolean);
  save('track', {
    syms: [...new Set([conf.hero, ...names.keys(), ...fx])], hero: { s: conf.hero, n: nameOf(conf.hero) },
    remind: conf.remind ? [...names].filter(([s]) => Q[s]?.type === 'EQUITY').map(([s, n]) => ({ s, n: Core.keyword(n) })) : []
  });
}
// Code ISIN -> symbole Yahoo, de préférence sur une place en euros
const CRYPTO = { Bitcoin: 'BTC-EUR', Ethereum: 'ETH-EUR', Solana: 'SOL-EUR', XRP: 'XRP-EUR', Cardano: 'ADA-EUR', Dogecoin: 'DOGE-EUR', Litecoin: 'LTC-EUR', Polkadot: 'DOT-USD', Chainlink: 'LINK-EUR' };
let resolveAt = 0, resolving = false;
async function resolveSymbols() {
  const todo = [...new Map(tx.filter(t => t.i && !symOf[t.i]).map(t => [t.i, t])).values()];
  if (!todo.length || resolving || Date.now() < resolveAt) return;
  resolving = true;
  let failed = false;
  for (let i = 0; i < todo.length; i += 5) (await Promise.allSettled(todo.slice(i, i + 5).map(async t => {
    if (/CRYPTO/i.test(t.a) || t.i.startsWith('XF000')) { const s = CRYPTO[t.n.replace(/ \(.*/, '')]; if (s) symOf[t.i] = { s }; return; }
    const l = (JSON.parse(await get('https://query1.finance.yahoo.com/v1/finance/search?quotesCount=10&newsCount=0&q=' + t.i)).quotes || []).filter(q => q.symbol);
    const rank = q => t.i.startsWith('US') && !q.symbol.includes('.') ? 0 : 1 + ['.PA', '.AS', '.DE', '.MI', '.MC', '.BR'].findIndex(e => q.symbol.endsWith(e)) || 9;
    if (l.length) symOf[t.i] = { s: l.sort((a, b) => rank(a) - rank(b))[0].symbol };
  }))).forEach(r => { if (r.status === 'rejected') failed = true; });
  resolving = false;
  // Panne : nouvel essai à la prochaine actualisation. Valeur inconnue de Yahoo : dans une heure.
  resolveAt = failed ? 0 : Date.now() + 36e5;
  save('symOf', symOf);
}
async function loadWallet() { resolveAt = 0; await resolveSymbols(); await fetchQuotes(walletSymbols()); if (walletSymbols().some(s => !Q[s])) await fetchQuotes(walletSymbols()); await fetchExchange(); share(); if (!sheet) render(); }
const euro = (x, sign) => conf.hide ? '•••' : (sign ? signed(x) : nf(x, 2)) + ' €';
const parts = q => conf.hide ? '•••' : q.toLocaleString('fr-FR', { maximumFractionDigits: 4 }) + (q >= 2 ? ' parts' : ' part');
const gainHtml = (g, base) => `<span class="${cls(g)}">${euro(g, true)}${base > 0 ? ` (${signed(g / base * 100)} %)` : ''}</span>`;
/* Courbe du portefeuille : recalculée avec les cours passés, téléchargés une fois par jour */
const today = () => new Date().toLocaleDateString('sv');
const noHist = { day: '', first: '', H: {} };
let hist = load('hist', noHist), histBusy = false, histFail = false, histAt = 0;
const histNeed = () => [...new Set([...walletSymbols(), ETF, ...Object.values(hist.H).map(h => Core.fx(h.c).fx)])].filter(s => s && !hist.H[s]);
async function loadHistory() {
  const first = tx.map(t => t.d.slice(0, 10)).sort()[0];
  if (!first || histBusy || Date.now() < histAt) return;
  if (hist.day !== today() || first < hist.first) hist = { day: today(), first, H: {} };
  if (!histNeed().length) return loadFine();
  const from = Date.parse(hist.first) / 1e3 - 14 * 86400;
  histBusy = true; histFail = false;
  for (let l; !histFail && (l = histNeed().slice(0, 5)).length;) await Promise.all(l.map(async s => {
    try { hist.H[s] = Core.history(JSON.parse(await get(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(s)}?period1=${from}&period2=${Math.ceil(Date.now() / 1e3)}&interval=1d&events=split`)).chart.result[0]); }
    // Valeur inconnue de Yahoo : laissée de côté. Panne : nouvel essai un peu plus tard.
    catch (e) { if (/HTTP 4(00|04|22)/.test(e.message)) hist.H[s] = { c: 'EUR', pts: [], splits: [] }; else histFail = true; }
  }));
  if (!histFail) loadFine();
  histBusy = false; histAt = histFail ? Date.now() + 3e4 : 0;
  if (!histFail && tx.length) save('hist', hist);
  if (tab === 'wallet' && !sheet) render(); else if (sheet?.range === 'buy') showSince(true);
}
// Dernier mois : un cours tous les quarts d'heure
const FINE = 31, fineFrom = () => Core.stamp(Date.now() - FINE * 864e5).slice(0, 10);
let fine = { t: 0, H: {} }, fineBusy = false, fineFail = false, fineAt = 0;
async function loadFine() {
  const from = fineFrom(), keys = [...new Set([...wallet().held.map(p => p.key), ...tx.filter(t => t.d >= from).map(keyOf)])].filter(k => hist.H[k]?.pts.length);
  const syms = [...new Set([...keys, ETF, ...keys.map(k => Core.fx(hist.H[k].c).fx)])].filter(Boolean);
  if (fineBusy || Date.now() < fineAt || (Date.now() - fine.t < 9e5 && syms.every(s => fine.H[s]))) return;
  fineBusy = true; fineFail = false;
  const H = {}, start = Math.floor(Date.now() / 1e3) - (FINE + 1) * 86400;
  for (let i = 0; i < syms.length && !fineFail; i += 5) await Promise.all(syms.slice(i, i + 5).map(async s => {
    try { H[s] = Core.fine(JSON.parse(await get(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(s)}?period1=${start}&period2=${Math.ceil(Date.now() / 1e3)}&interval=15m`)).chart.result[0], Date.now()); }
    catch (e) { if (/HTTP 4(00|04|22)/.test(e.message)) H[s] = []; else fineFail = true; }
  }));
  fineBusy = false;
  if (fineFail) fineAt = Date.now() + 3e4; else fine = { t: Date.now(), H };
  if (tab === 'wallet' && !sheet) renderCurve(); else if (sheet?.range === 'buy') showSince(true);
}
const histReady = () => hist.day === today() && !histNeed().length;
// Cours passés prêts pour Core.curve. Dernier point : le cours affiché dans le reste de l'appli
function series() {
  const now = Core.stamp(Date.now()), start = fineFrom();
  const H = Object.fromEntries(Object.entries(hist.H).map(([s, h]) => [s, h.pts.length ? { ...h, pts: Core.blend(h.pts, fine.H[s], start, now, Q[s]?.p) } : h])), out = { ...H };
  for (const s in H) { const l = L[s] && live(s)?.ls, f = Core.fx(H[s].c).fx; if (l && H[s].pts.length && (!f || H[f]?.pts.length)) out[s] = Core.withExchange(H[s], f && H[f].pts, l, now); }
  return { now, start, H: out };
}
// Moment d'un point de courbe ; une clôture (23:59) est placée à midi pour garder le bon jour partout
const daily = d => d.endsWith('T23:59'), msOf = d => Date.parse(daily(d) ? d.slice(0, 10) + 'T12:00Z' : d + 'Z');
/* Courbe d'une action depuis son achat, en euros. prev : prix d'achat moyen. null : cours récents pas encore chargés */
function sinceBuy(p, { H, start, now }) {
  const l = Core.since(Core.curve(Core.noFees(tx).filter(t => keyOf(t) === p.key), keyOf, H, ETF, start, now)), close = l[0]?.d.slice(0, 10) >= start;
  if (close && !fine.t && !fineFail) return null;
  // Achat ancien : un point par jour suffit
  const pts = l.filter((r, i) => close || !i || i === l.length - 1 || l[i + 1].d.slice(0, 10) !== r.d.slice(0, 10)).map(r => [msOf(r.d) / 1e3, r.p, daily(r.d), r.avg]);
  return { pts, buys: l.filter(r => r.buy).map(r => msOf(r.d) / 1e3), p: l.at(-1)?.p, prev: p.cost > 0 ? p.cost / p.q : null, c: 'EUR' };
}
// Petites courbes sous "Mes positions"
function drawMinis(data) {
  const held = wallet().held;
  document.querySelectorAll('#tab-wallet .mini').forEach(box => {
    const p = held.find(x => x.key === box.dataset.k), q = p && sinceBuy(p, data); if (!q) return;
    const n = q.pts.length, step = Math.ceil(n / 160);
    box.innerHTML = n < 2 ? '<small>La courbe commencera avec les prochains cours.</small>' : path(q.pts.filter((x, i) => i % step === 0 || i === n - 1), 360, 56, 4, q)
      + `<small>${q.buys.length > 1 ? 'Premier achat' : 'Acheté'} le ${esc(day(q.pts[0][0] * 1e3, dayYear(q.pts[0][0] * 1e3)))}${q.prev ? `, ${q.buys.length > 1 ? 'prix moyen ' : 'à '}${euro(q.prev)}` : ''}</small>`;
  });
}
// Code, bouton, texte, nombre de jours
const PERIODS = [['1d', '1 j', '1 jour', 1], ['1w', '1 sem.', '1 semaine', 7], ['1m', '1 mois', '1 mois', 30], ['6m', '6 mois', '6 mois', 182], ['1y', '1 an', '1 an', 365], ['all', 'Tout', '', 0]];
function renderCurve() {
  const box = $('w-curve'); if (!box) return;
  const note = t => { box.innerHTML = `<p class="note">${t}</p>`; };
  loadHistory();
  if (!histReady()) return note(histFail ? 'Courbe indisponible pour le moment. Vérifie ta connexion.' : 'Chargement de la courbe…');
  const data = series(), { now, start, H } = data;
  drawMinis(data);
  const ops = Core.noFees(pick.size ? tx.filter(t => pick.has(keyOf(t))) : tx);
  const all = Core.curve(ops, keyOf, H, ETF, start, now);
  if (all.length < 2) return note(all.length ? 'La courbe commencera avec les prochains cours.' : "Pas d'historique de cours pour tes valeurs.");
  // Point de départ : le dernier cours avant la période. "1 jour" part de la clôture précédant la dernière séance, comme « Aujourd'hui ».
  const begin = p => { if (!p[3]) return 0; const c = p[3] === 1 ? (all.slice(0, -1).findLast(r => r.own) || all[0]).d.slice(0, 10) : Core.stamp(Date.now() - p[3] * 864e5); return all.findLastIndex(r => r.d < c); };
  const periods = PERIODS.filter(p => begin(p) >= 0), cur = periods.find(p => p[0] === conf.wr) || periods.at(-1), versus = conf.wm === 'e';
  const from = begin(cur), rows = all.slice(from), close = rows[0].d.slice(0, 10) >= start || cur[3] && cur[3] <= 30;
  if (close && !fine.t && !fineFail) return note('Chargement de la courbe…');
  const cmp = Core.versus(all, from), end = cmp.at(-1), gap = end.me - end.etf, over = cur[2] ? ' sur ' + cur[2] : '';
  const lost = [...new Set(ops.filter(t => !H[keyOf(t)]?.pts.length).map(t => t.n))];
  const chip = (act, k, on, label) => `<button class="chip" data-act="${act}" data-k="${k}" aria-pressed="${on}">${label}</button>`;
  box.innerHTML = `<div class="chips">${chip('w-mode', 'v', !versus, 'Valeur')}${chip('w-mode', 'e', versus, 'Face à un ETF Monde')}</div>
    <p class="trend">${versus ? (Math.abs(gap) < 1 ? `Tu fais comme un ETF Monde${over}.` : `Tu es ${conf.hide ? '' : `<b class="${cls(gap)}">${nf(Math.abs(gap), 2)} €</b> `}${gap > 0 ? 'devant' : 'derrière'} un ETF Monde${over}.`) : `Gain total${over}, sans les frais : <b>${euro(end.me, true)}</b>`}</p>
    <div class="chart" id="w-chart" role="img"></div>
    <div class="keys"><span><i></i>${versus ? 'Mon gain' : pick.size ? 'Valeur du choix' : 'Mon portefeuille'}</span><span><i class="alt"></i>${versus ? "Gain avec l'ETF" : "Prix d'achat"}</span></div>
    ${periods.length > 1 ? `<div class="chips">${periods.map(p => chip('w-period', p[0], p === cur, p[1])).join('')}</div>` : ''}
    <p class="note">${versus ? "Comme si tu avais mis le même argent, les mêmes jours, dans l'ETF iShares Core MSCI World (sans frais d'achat)." : 'Le gain total compte aussi tes ventes et tes dividendes.'}${lost.length ? ` Pas dans la courbe, faute d'historique : ${esc(lost.join(', '))}.` : ''}</p>`;
  // Sur une longue période, un point par jour suffit
  drawCurve(rows.flatMap((r, i) => versus ? [[r.d, cmp[i].me, cmp[i].etf]] : r.own || !i ? [[r.d, r.v, r.cost]] : []).filter((p, i, l) => close || !i || i === l.length - 1 || l[i + 1][0].slice(0, 10) !== p[0].slice(0, 10)), versus, cur[3] === 1);
}
// pts : [moment, ma courbe, courbe de comparaison]
// Sans courbe de comparaison : p[2] absent
function drawCurve(pts, versus, oneDay, ref = "Prix d'achat", box = $('w-chart'), title = 'Courbe du portefeuille') {
  const W = box.clientWidth || 360, H = 220, L = 16, R = 66, T = 52, B = 24, v = pts.flatMap(p => [p[1], p[2] ?? p[1]]), both = pts[0][2] != null, lo = Math.min(...v), hi = Math.max(...v), k = (hi - lo) || 1;
  const X = i => L + (W - L - R) * i / (pts.length - 1), Y = x => T + (H - T - B) * (1 - (x - lo) / k), eu = x => conf.hide ? '•••' : (versus ? signed(x, k < 10 ? 2 : 0) : nf(x, k < 10 ? 2 : 0)) + ' €';
  const line = n => pts.map((p, i) => (i ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(p[n]).toFixed(1)).join('');
  const ms = msOf, long = ms(pts.at(-1)[0]) - ms(pts[0][0]) > 200 * 864e5;
  const same = oneDay || day(ms(pts[0][0])) === day(ms(pts.at(-1)[0])), when = d => same && !d.endsWith('T23:59') ? hm(ms(d)) : day(ms(d), long ? { month: 'short', year: 'numeric' } : undefined);
  box.setAttribute('aria-label', conf.hide ? title : `${title}, de ${eu(pts[0][1])} à ${eu(pts.at(-1)[1])}`);
  box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" style="height:${H}px">${(hi > lo ? [lo, (lo + hi) / 2, hi] : [lo]).map(g => `<path d="M${L} ${Y(g)}H${W - R}" stroke="var(--line)" stroke-width="1"/><text x="${W - R + 6}" y="${Y(g) + 4}">${eu(g)}</text>`).join('')}
    ${both ? `<path stroke="var(--mute)" stroke-width="1.6" stroke-dasharray="5 4" d="${line(2)}"/>` : ''}<path stroke="var(--accent)" stroke-width="2.2" d="${line(1)}"/>
    <text x="${L}" y="${H - 5}">${esc(when(pts[0][0]))}</text><text x="${W - R}" y="${H - 5}" text-anchor="end">${esc(when(pts.at(-1)[0]))}</text><g></g></svg><div class="tip" hidden></div>`;
  const tip = box.querySelector('.tip'), cross = box.querySelector('g');
  const move = e => {
    const i = Math.max(0, Math.min(pts.length - 1, Math.round((e.clientX - box.getBoundingClientRect().left - L) / (W - L - R) * (pts.length - 1)))), p = pts[i];
    cross.innerHTML = `<path d="M${X(i)} ${T}V${H - B}" stroke="var(--mute)" stroke-width="1"/><circle cx="${X(i)}" cy="${Y(p[1])}" r="4.5" fill="var(--accent)" stroke="var(--bg)" stroke-width="2"/>`;
    tip.innerHTML = `${euro(p[1], versus)}${both ? `<small>${versus ? 'ETF' : ref} : ${euro(p[2], versus)}</small>` : ''}<small>${esc(day(ms(p[0]), { day: 'numeric', month: 'short', year: 'numeric' }) + (p[0] >= fineFrom() && !p[0].endsWith('T23:59') ? ' à ' + hm(ms(p[0])) : ''))}</small>`; tip.hidden = false;
    tip.style.left = Math.max(8, Math.min(W - tip.offsetWidth - 8, X(i) - tip.offsetWidth / 2)) + 'px';
  };
  const out = () => { cross.innerHTML = ''; tip.hidden = true; };
  box.onpointerdown = move; box.onpointermove = move; box.onpointercancel = out;
  box.onpointerleave = e => { if (e.pointerType === 'mouse') out(); };
  box.hideTip = out;
}
/* Espèces du compte Trade Republic. flows : mouvements du fichier importé, marks : soldes écrits à la main, to : fin du fichier */
const noCash = { flows: [], marks: [], to: 0 };
let cash = load('cash', noCash);
const cashNow = () => Core.balance(cash, tx)?.at(Date.now()) ?? null;
function cashHtml() {
  const v = cashNow();
  if (v == null) return `<h3>Espèces</h3><p class="note">L'argent pas encore investi sur Trade Republic. Écris ton solde, ou importe leur fichier pour avoir toute la courbe d'un coup.</p>
    <div class="two"><button class="btn" data-act="cash-edit">Écrire mon solde</button><button class="btn soft" data-act="import">Importer</button></div>`;
  const last = Math.max(cash.to || 0, ...cash.marks.map(m => m[0]));
  return `<h3>Espèces</h3><div class="price"><div class="big"><b>${euro(v)}</b></div></div><div id="c-curve"></div>
    <p class="note">Vérifié le ${esc(day(last, { day: 'numeric', month: 'long' }))}. Tes achats et tes ventes sont comptés tout seuls. Après un dépôt, un retrait, des intérêts ou un paiement par carte, écris ton nouveau solde ou refais un import.</p>
    <div class="two"><button class="btn soft" data-act="cash-edit">Corriger mon solde</button><button class="btn soft" data-act="import">Importer</button></div>`;
}
function renderCash() {
  const box = $('c-curve'), b = box && Core.balance(cash, tx); if (!b) return;
  // Un point par jour : le solde du soir
  const all = [], end = new Date(); end.setHours(23, 59, 59, 999);
  const d = new Date(b.start); d.setHours(23, 59, 59, 999);
  for (; d <= end; d.setDate(d.getDate() + 1)) all.push([localDay(d) + 'T23:59', b.at(+d)]);
  if (all.length < 2) { box.innerHTML = '<p class="note">La courbe commencera demain, puis avancera chaque jour. Pour voir le passé tout de suite, importe le fichier de Trade Republic.</p>'; return; }
  const periods = PERIODS.filter(p => p[3] !== 1 && p[3] < all.length - 1), cur = periods.find(p => p[0] === conf.cr) || periods.at(-1), pts = cur[3] ? all.slice(-cur[3] - 1) : all;
  box.innerHTML = `<p class="trend">${cur[2] ? 'Changement sur ' + cur[2] : 'Changement depuis le début'} : <b>${euro(pts.at(-1)[1] - pts[0][1], true)}</b></p><div class="chart" id="c-chart" role="img"></div>
    ${periods.length > 1 ? `<div class="chips">${periods.map(p => `<button class="chip" data-act="c-period" data-k="${p[0]}" aria-pressed="${p === cur}">${p[1]}</button>`).join('')}</div>` : ''}`;
  drawCurve(pts, false, false, '', $('c-chart'), 'Courbe des espèces');
}
function openCash() {
  const v = cashNow();
  showSheet({ kind: 'cash' }, 'Mes espèces', `<p class="trend">Le montant écrit à côté d'« Espèces » dans Trade Republic.</p><form class="grid" id="cash-form"><label>Solde en €<input class="field" id="cash-v" inputmode="decimal" autocomplete="off" placeholder="0" value="${v == null || conf.hide ? '' : String(v).replace('.', ',')}"></label><label>À la fin du<input class="field" id="cash-d" type="date" value="${today()}" max="${today()}"></label><button class="btn">Enregistrer</button></form>
    <p class="note">Avec une date passée, la courbe part de ce jour-là et tes achats depuis sont déduits. Un nouveau solde à la même date remplace l'ancien. Tout reste sur ton téléphone.</p>`);
  $('cash-v').focus();
}
// Valeurs choisies en haut de l'onglet ; vide : tout le portefeuille
let pick = new Set();
const shortName = n => Core.keyword(n);
// Résultat si on vend tout maintenant : frais et taxe d'achat, plus 1 € par ordre de vente (n ordres)
const SELL_FEE = 1, sellNow = (w, n) => gainHtml(w.gain - w.fees - n * SELL_FEE, w.cost + w.fees);
const sellText = (w, n) => `Si je vends maintenant<br>avec ${euro(w.fees - w.tax + n * SELL_FEE)} de frais${w.tax >= .005 ? ` et ${euro(w.tax)} de taxe` : ''}`;
// Gain depuis le premier achat, ventes et dividendes compris
const sinceStart = p => p.total == null ? '' : `<span class="${cls(p.total)}">${Math.abs(p.total) < .005 ? '' : p.total > 0 ? 'Gain ' : 'Perte '}${euro(p.total, true)}${p.paid > 0 ? ` (${signed(p.total / p.paid * 100)} %)` : ''}</span>`;
const cashed = p => Math.abs(p.real + p.div) < .01 || !p.q ? '' : `<small>dont ${euro(p.real + p.div, true)} déjà encaissés</small>`;
function pickTop(full) {
  const l = [...full.held, ...full.sold];
  if (l.length < 2) return '';
  return `<div class="chips" id="w-pick" role="group" aria-label="Actions affichées"><button class="chip" data-act="w-pick" data-s="" aria-pressed="${!pick.size}">Tout</button>${l.map(p => `<button class="chip" data-act="w-pick" data-s="${esc(p.key)}" aria-pressed="${pick.has(p.key)}">${esc(shortName(p.n))}</button>`).join('')}</div>`
    + (pick.size ? `<p class="note">Montants et courbe pour ${pick.size > 1 ? pick.size + ' actions' : 'cette action'} seulement.</p>` : '');
}
/* ---------- Bot de trading (argent virtuel), lu dans un dépôt GitHub privé ---------- */
const BOTS = [['trade_republic', 'Principal', 'Le compte de référence : 12 % maximum par action.'], ['essai_v3', 'Essai 20 %', 'Mêmes décisions que le principal, mais 20 % par action.'], ['essai_mensuel', 'Essai mensuel', 'Même méthode, relue une fois par mois.'], ['compte_large', '74 actions', 'Même méthode sur 74 actions de 6 pays.'], ['crypto', 'Crypto', 'Bitcoin et Ethereum, sans levier.'], ['crypto_reactif', 'Crypto réactif', 'Comme le compte Crypto, mais il achète et vend plus vite (moyenne de 20 jours au lieu de 50).']];
let who = 'me', botId = 'trade_republic', bot = load('bot', {}), botBusy = false, botError = '', botAt = 0;
const botOn = () => N ? N.botReady() : !!Object.keys(bot).length;
const botSymbols = () => { const b = bot[botId]; if (!b) return []; const s = [...new Set([...Object.keys(b.p.positions), ...b.o.map(o => o.ticker)])]; return s.concat(s.map(k => Q[k] && Core.fx(Q[k].c).fx).filter(Boolean)); };
const whoTop = () => `<div class="chips" role="group" aria-label="Portefeuille affiché">${[['me', 'Mon argent'], ['bot', 'Le bot (virtuel)']].map(w => `<button class="chip" data-act="who" data-k="${w[0]}" aria-pressed="${who === w[0]}">${w[1]}</button>`).join('')}</div>`;
const showBot = () => { if (who === 'bot' && tab === 'wallet' && !sheet) render(); };
async function loadBot(force) {
  const id = botId;
  if (!N || !N.botReady() || botBusy || !force && (Date.now() - (bot[id]?.t || 0) < 6e5 || Date.now() < botAt)) return;
  botBusy = true;
  try {
    const [p, o] = await Promise.all(['portfolio', 'orders'].map(f => new Promise((ok, ko) => { waiting[++netId] = [ok, ko]; N.fetchBot(netId, id + '/' + f + '.json'); })));
    const d = Core.botData(JSON.parse(p), JSON.parse(o)); if (!d) throw new Error('format');
    bot[id] = { ...d, t: Date.now() }; save('bot', bot); botError = '';
  } catch (e) {
    botAt = Date.now() + 6e4; // pas de nouvel essai en boucle
    const fresh = /HTTP 404/.test(e.message) && Object.keys(bot).some(k => k !== id); // la clé marche pour un autre compte : celui-ci n'a rien écrit
    botError = fresh ? "Ce compte n'a pas encore commencé. Il apparaîtra après sa première journée." : /HTTP 401/.test(e.message) ? 'GitHub refuse la clé : elle est fausse ou expirée.' : /HTTP 40[34]/.test(e.message) ? "La clé ne donne pas accès au dépôt bot-trading. Vérifie qu'il est bien coché." : e.message === 'format' ? 'Les fichiers du bot ont changé de forme.' : 'Bot injoignable pour le moment.';
  }
  botBusy = false;
  if (id !== botId) return loadBot(true);
  showBot(); await fetchQuotes(botSymbols()); if (botSymbols().some(s => !Q[s])) await fetchQuotes(botSymbols()); showBot();
}
function renderBot() {
  const box = $('tab-wallet'), forget = N && N.botReady() ? '<button class="more" data-act="bot-forget">Retirer la clé GitHub</button>' : '';
  if (!botOn()) {
    if ($('bot-form')) return;
    box.innerHTML = whoTop() + `<h3>Connecter le bot</h3><p class="trend">Les comptes du bot sont dans ton dépôt GitHub privé. La Cote a besoin d'une clé qui permet seulement de les lire.</p>
      <ol class="steps"><li>Touche « Créer la clé » et connecte-toi à GitHub.</li><li>Dans « Repository access », choisis « Only select repositories », puis <b>bot-trading</b>.</li><li>Dans « Permissions », vérifie que « Contents » est sur « Read-only ».</li><li>Touche « Generate token », copie la clé et reviens ici.</li></ol>
      <button class="btn wide" data-act="bot-create">Créer la clé</button>
      <form class="add" id="bot-form" style="margin-top:12px"><input class="field" id="bot-key" type="password" autocomplete="off" placeholder="Colle la clé ici" aria-label="Clé GitHub"><button class="btn">Connecter</button></form>
      <p class="note">La clé reste sur ce téléphone. Elle n'est ni dans la sauvegarde de La Cote, ni dans celle de Google.</p>`;
    return;
  }
  const info = BOTS.find(b => b[0] === botId), d = bot[botId], scroll = $('bot-pick')?.scrollLeft || 0;
  const top = whoTop() + `<div class="chips" id="bot-pick" role="group" aria-label="Compte du bot">${BOTS.map(b => `<button class="chip" data-act="bot-pick" data-s="${b[0]}" aria-pressed="${b[0] === botId}">${b[1]}</button>`).join('')}</div><p class="note">Argent virtuel, aucun ordre réel. ${info[2]}</p>${botError ? `<p class="note"><b class="down">${esc(botError)}</b></p>` : ''}`;
  if (!d) { box.innerHTML = top + (botError ? '' : '<div class="empty">Chargement du bot…</div>') + forget; $('bot-pick').scrollLeft = scroll; return loadBot(); }
  const b = Core.bot(d.p, d.o, inEuro), name = s => NAMES[s] || IDEAS.find(i => i[0] === s)?.[1] || Q[s]?.n || s, date = x => day(Date.parse(x + 'T12:00Z')), late = b.day && Date.now() - Date.parse(b.day) > 5 * 864e5;
  const order = o => { const buy = o.side === 'BUY', p = o.status === 'filled' ? o.fill_price : o.ref_price; return `<button class="row plain" data-act="${Q[o.ticker] ? 'open' : 'nothing'}" data-s="${esc(o.ticker)}" data-n="${esc(name(o.ticker))}"><span><span class="n">${esc(name(o.ticker))}</span><small>${buy ? 'Achat' : 'Vente'}${o.status === 'filled' ? ' le ' + date(o.fill_date) : ' prévu' + (buy ? '' : 'e') + ', décidé' + (buy ? '' : 'e') + ' le ' + date(o.signal_date)}</small></span><span class="v">${typeof p === 'number' ? nf(o.qty * p, 2) + ' €' : ''}<small>${parts(o.qty)}</small></span></button>`; };
  box.innerHTML = top + `<div class="total"><div><span class="big"><b>${nf(b.value, 2)} €</b></span><dl class="lines"><div><dt>Depuis le début</dt><dd><span class="${cls(b.gain)}">${signed(b.gain)} € (${signed(b.gain / b.start * 100)} %)</span></dd></div><div><dt>Pas investi</dt><dd>${nf(b.cash, 2)} €</dd></div></dl></div></div>
    <p class="note">${b.day ? `Dernière séance jouée : ${date(b.day)}` : ''}${late ? ' <b class="down">(le bot semble arrêté)</b>' : ''}${b.live ? '' : '<br>Valeur de cette séance, en attendant tous les cours.'}</p>
    <h3>Évolution</h3>${b.curve.length > 1 ? '<div class="chart" id="w-chart" role="img"></div><div class="keys"><span><i></i>Le bot</span><span><i class="alt"></i>Argent de départ</span></div>' : '<p class="note">La courbe commencera après la deuxième séance.</p>'}
    <h3>Ses positions</h3>` + (b.held.map(p => { const share = p.value == null ? 0 : p.value / b.value * 100; return `<button class="row plain pos" data-act="${Q[p.s] ? 'open' : 'nothing'}" data-s="${esc(p.s)}" data-n="${esc(name(p.s))}"><span><span class="n">${esc(name(p.s))}</span><small>${p.q.toLocaleString('fr-FR', { maximumFractionDigits: 4 })} part${p.q >= 2 ? 's' : ''}${share ? `, ${nf(share, 0)} % du compte` : ''}</small></span><span class="v">${p.value == null ? '<small>Cours en attente</small>' : nf(p.value, 2) + ' €'}${p.total == null ? '' : `<span class="${cls(p.total)}">${p.total < 0 ? 'Perte' : 'Gain'} ${signed(p.total)} € (${signed(p.total / p.paid * 100)} %)</span>`}</span><span class="share"><i style="width:${share.toFixed(1)}%"></i></span></button>`; }).join('') || '<p class="note">Aucune pour le moment.</p>')
    + (b.wait.length ? `<h3>Ordres prévus (${b.wait.length})</h3>` + b.wait.slice(0, 8).map(order).join('') + (b.wait.length > 8 ? `<p class="note">Et ${b.wait.length - 8} autres.</p>` : '') : '')
    + (b.done.length ? '<h3>Derniers ordres</h3>' + b.done.slice(0, 8).map(order).join('') : '') + forget;
  $('bot-pick').scrollLeft = scroll;
  if (b.curve.length > 1) drawCurve(b.live ? [...b.curve, [Core.stamp(Date.now()), b.value, b.start]] : b.curve, false, false, 'Départ');
  loadBot();
}
// Marchés fermés : le dire sous le total, sinon on croit que la valeur peut encore bouger
function shutNote(held) {
  const known = held.filter(p => Q[p.key]?.t), shut = known.filter(p => isShut(live(p.key)));
  if (!shut.length) return '';
  if (shut.length < known.length) return `<p class="state"><span class="shut">Marché fermé</span> pour ${shut.length} position${shut.length > 1 ? 's' : ''} sur ${known.length}.</p>`;
  return `<p class="state"><span class="shut">Marché fermé</span> Les cours ne bougent plus jusqu'à la prochaine ouverture.${shut.some(p => Core.fx(Q[p.key].c).fx) ? ' Seul le taux de change peut encore faire varier un peu le total.' : ''}</p>`;
}
function renderWallet() {
  if (who === 'bot') return renderBot();
  const full = wallet(), keys = new Set([...full.held, ...full.sold].map(p => p.key));
  pick = new Set([...pick].filter(k => keys.has(k))); if (pick.size === keys.size) pick.clear();
  const w = pick.size ? wallet(pick) : full, scroll = $('w-pick')?.scrollLeft || 0, both = w.held.filter(p => p.src.has('me') && p.src.size > 1), top = notifTop();
  if (!full.held.length && !full.sold.length) {
    $('tab-wallet').innerHTML = `${whoTop()}${top}<div class="empty"><strong>Ton portefeuille est vide</strong>Importe tes achats depuis Trade Republic, ou note-les un par un.</div>
      <div class="two"><button class="btn" data-act="import">Importer de Trade Republic</button><button class="btn soft" data-act="search">Noter un achat</button></div><button class="more" data-act="pick">Restaurer une sauvegarde</button>` + cashHtml();
    renderCash();
    return;
  }
  $('tab-wallet').innerHTML = `${whoTop()}${top}${pickTop(full)}<div class="total"><div><span class="big"><b>${euro(w.value)}</b></span>
      ${shutNote(w.held)}<dl class="lines"><div><dt>${allShut(w.held.map(p => p.key), live) && !w.held.some(p => sameDay(live(p.key).t * 1e3)) ? 'Dernière séance' : "Aujourd'hui"}</dt><dd>${gainHtml(w.value - w.before, w.before)}</dd></div>
      ${w.cost > 0 ? `<div><dt>Sans les frais</dt><dd>${gainHtml(w.gain, w.cost)}</dd></div>` : ''}
      ${w.cost > 0 ? `<div><dt>${sellText(w, w.held.filter(p => p.gain != null).length)}</dt><dd>${sellNow(w, w.held.filter(p => p.gain != null).length)}</dd></div>` : ''}
      ${Math.abs(w.real) >= .01 ? `<div><dt>Déjà revendu, frais compris</dt><dd>${gainHtml(w.realNet, 0)}</dd></div>` : ''}
      ${w.div >= .01 ? `<div><dt>Dividendes</dt><dd>${gainHtml(w.div, 0)}</dd></div>` : ''}
      ${!pick.size && cashNow() != null ? `<div><dt>Avec mes espèces</dt><dd>${euro(w.value + cashNow())}</dd></div>` : ''}</dl></div>
      <button class="ic" data-act="hide" aria-pressed="${conf.hide}" aria-label="Masquer les montants"><svg viewBox="0 0 24 24"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/>${conf.hide ? '<path d="M4 20L20 4"/>' : '<circle cx="12" cy="12" r="2.8"/>'}</svg></button></div>
    <h3>Évolution</h3><div id="w-curve"></div>${pick.size ? '' : cashHtml()}
    ${w.held.length ? '<h3>Mes positions</h3><p class="note">Gain ou perte sans les frais, et courbe de chaque action depuis que tu l\'as achetée. Pointillés : le prix d\'achat. Touche une action pour voir en grand.</p>' : ''}` + w.held.map(p => {
      const share = p.value == null || !full.value ? 0 : p.value / full.value * 100;
      return `<button class="row plain pos" data-act="${Q[p.key] ? 'open' : 'nothing'}" data-r="buy" data-s="${esc(p.key)}" data-n="${esc(p.n)}"><span><span class="n">${esc(p.n)}</span><small>${parts(p.q)}${share ? `, ${nf(share, 0)} % du total` : ''}</small>${isShut(live(p.key)) ? `<small>${status(live(p.key))}</small>` : ''}${cashed(p)}</span>
        <span class="v">${p.value == null ? `<small>${resolveAt && !offline ? 'Cours introuvable' : 'Cours en attente'}</small>` : euro(p.value)}${sinceStart(p)}</span>${p.gain == null ? '' : `<span class="sell"><small>${sellText(p, 1)}</small>${sellNow(p, 1)}</span>`}${Q[p.key] ? `<span class="mini" data-k="${esc(p.key)}"></span>` : ''}<span class="share"><i style="width:${share.toFixed(1)}%"></i></span></button>`;
    }).join('')
    + (w.sold.length ? '<h3>Déjà revendues</h3>' + w.sold.map(p => `<button class="row plain" data-act="open" data-s="${esc(p.key)}" data-n="${esc(p.n)}"><span><span class="n">${esc(p.n)}</span><small>Tout vendu, frais compris</small></span><span class="v">${sinceStart(p)}</span></button>`).join('') : '')
    + (w.missing ? `<p class="note">${w.missing > 1 ? w.missing + ' positions ne sont pas comptées' : "Une position n'est pas comptée"} dans le total, faute de cours.</p>` : '')
    + (both.length ? `<p class="note">Attention : ${esc(both.map(p => p.n).join(', '))} vient de Trade Republic et de tes notes à la main. Supprime tes notes pour ne pas compter deux fois.</p>` : '')
    + `<div class="two"><button class="btn" data-act="import">Mettre à jour</button><button class="btn soft" data-act="search">Noter un achat</button></div>
      <p class="note">Cours de LS Exchange, la bourse de Trade Republic. Leur pourcentage peut être différent, car ils comptent parfois les frais d'achat. « Si je vends maintenant » compte 1 € à l'achat, 1 € à la vente et la taxe d'achat s'il y en a une. Le portefeuille reste sur ce téléphone.</p>`;
  if ($('w-pick')) $('w-pick').scrollLeft = scroll;
  renderCurve(); renderCash();
}
/* ---------- Achats et ventes lus dans les notifications ---------- */
const listening = () => !!N && N.listening();
const dropTrade = id => N ? N.dropTrade(id) : save('trn', load('trn', []).filter(x => x.id !== id));
const knownValues = () => [...wallet().held.map(p => ({ s: p.key, n: p.n })), ...watch.map(w => ({ s: w.s, n: w.n }))].filter((x, i, l) => l.findIndex(y => y.s === x.s) === i);
const titleKey = x => Core.fold(x.title + ' ' + x.text).replace(/[\d.,]+/g, '').replace(/\s+/g, ' ').trim();
// m : texte de la notification, gardé pour pouvoir changer d'action plus tard
const addTrade = (x, v, dir, q, amount, c, more) => { tx.push({ id: x.id, d: new Date(x.t).toISOString(), i: v.i || '', s: v.s, n: v.n, a: '', src: 'tn', k: 't', q: dir * q, cash: Core.paid(dir, amount, c), ...c, ...more, m: [x.title, x.text] }); save('tx', tx); dropTrade(x.id); };
// Cours actuel en euros, 0 si inconnu
const inEuro = s => { const q = Q[s], f = q && Core.fx(q.c), rate = f && (f.fx ? Q[f.fx]?.p : 1); return rate && q.p != null ? q.p / rate / f.k : 0; };
// Ajoute ce qui est clair, met le reste dans "todo" pour que l'utilisateur complète
function takeTrades() {
  let added = 0; todo = [];
  if (Core.addFees(tx, !load('fees20', 0))) { save('tx', tx); share(); }
  save('fees20', 1);
  const late = Core.addCosts(tx, s => Q[s]?.type);
  if (late.length) { save('tx', tx); share(); toast(`Frais et taxe ajoutés : ${late.map(t => `${t.n}, ${euro(Math.abs(t.cash))}`).join(' ; ')}`); }
  for (const x of load('trn', [])) {
    if (tx.some(t => t.id === x.id)) { dropTrade(x.id); continue; }
    const r = Core.tradeNotif(x.title, x.text);
    if (!r || Core.imported(x.t, r, tx)) { dropTrade(x.id); continue; }
    const all = x.title + ' ' + x.text, owned = r.isin && Object.keys(symOf).includes(r.isin) ? symOf[r.isin].s : '';
    const known = knownValues(), hits = owned ? [{ s: owned, n: known.find(k => k.s === owned)?.n || r.isin }] : r.isin ? [] : Core.named(all, known);
    const v = hits.length === 1 ? hits[0] : null, cash = r.total || r.q * r.price;
    // Prix très loin du cours : sans doute mal lu
    const now = v ? inEuro(v.s) : 0, unit = r.price || (r.q ? cash / r.q : 0);
    const held = v && wallet().held.find(p => p.key === v.s)?.q || 0;
    if (r.sure && !r.free && v && now && !Core.far(cash / r.q, now) && (r.dir > 0 || r.q <= held + 1e-6)) { addTrade(x, v, r.dir, r.q, cash, Core.costs(all, r, r.dir, cash, v.s, Q[v.s]?.type)); added++; }
    else {
      // Un choix passé ne ressert que si le texte cite un nom et que le prix colle
      const old = Core.guess(x.title, x.text) && alias[titleKey(x)];
      todo.push({ ...x, r, hits: hits.length ? hits : old && !Core.far(unit, inEuro(old.s)) ? [old] : [] });
    }
  }
  if (added) { share(); toast(added > 1 ? added + ' opérations ajoutées au portefeuille' : 'Opération ajoutée au portefeuille'); }
  finishTrades();
}
// Cours en euros au moment de la notification, 0 si inconnu
async function priceAt(s, t) {
  if (!Q[s]) await fetchQuotes([s]);
  const f = Q[s] && Core.fx(Q[s].c); if (!f) return 0;
  if (f.fx && !Q[f.fx]) await fetchQuotes([f.fx]);
  if (Date.now() - t < 6e5) return inEuro(s);
  const rate = f.fx ? Q[f.fx]?.p : 1, r = JSON.parse(await get(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(s)}?range=5d&interval=5m&includePrePost=true`)).chart?.result?.[0];
  const p = r?.timestamp?.map((x, i) => [x * 1e3, r.indicators.quote[0].close[i]]).filter(x => x[1] != null && x[0] <= t).at(-1);
  // Bourse fermée depuis longtemps à ce moment-là : cours trop vieux
  return p && rate && t - p[0] < 4 * 864e5 ? p[1] / rate / f.k : 0;
}
// Cherche seul la valeur et le nombre de parts qui manquent. Au moindre doute, l'opération reste « À compléter ».
let finishing = false; const tried = {};
async function finishTrades() {
  if (finishing) return;
  finishing = true; let added = 0;
  try {
    for (const x of todo.filter(x => x.r.clear && !(Date.now() - tried[x.id] < 6e5))) {
      tried[x.id] = Date.now();
      try {
        const all = x.title + ' ' + x.text, name = x.r.isin || Core.guess(x.title, x.text);
        let v = x.hits.length === 1 ? x.hits[0] : null;
        if (!v && !x.hits.length && name) {
          const l = Core.listings((JSON.parse(await get('https://query1.finance.yahoo.com/v1/finance/search?quotesCount=10&newsCount=0&q=' + encodeURIComponent(name))).quotes || []).filter(q => q.symbol && /EQUITY|ETF/.test(q.quoteType)))
            .filter(q => !q.extra).map(q => ({ s: q.symbol, n: q.longname || q.shortname || q.symbol }));
          const hit = x.r.isin ? l.slice(0, 1) : Core.named(all, l);
          if (hit.length === 1) v = hit[0];
        }
        if (!v) continue;
        const now = await priceAt(v.s, x.t), f = Core.fill(x.r, now, wallet().held.find(p => p.key === v.s)?.q || 0);
        // Entre-temps, l'opération a pu être complétée à la main ou importée
        if (!f || !todo.some(y => y.id === x.id) || tx.some(t => t.id === x.id) || Core.imported(x.t, x.r, tx) || sheet?.kind === 'complete') continue;
        addTrade(x, { s: v.s, n: v.n }, x.r.dir, f.q, f.amount, x.r.free ? { fee: 0, tax: 0 } : Core.costs(all, x.r, x.r.dir, f.amount, v.s, Q[v.s]?.type), { ...(f.est && { est: 1 }), ...(x.r.free && { free: 1 }) });
        todo = todo.filter(y => y.id !== x.id); added++;
      } catch { delete tried[x.id]; }
    }
  } finally { finishing = false; }
  if (added) { toast(added > 1 ? added + ' opérations ajoutées au portefeuille' : 'Opération ajoutée au portefeuille'); await loadWallet(); }
}
function notifTop() {
  return todo.map(x => `<button class="row plain" data-act="complete" data-id="${esc(x.id)}"><span><span class="n">${esc(x.title || 'Trade Republic')}</span><small>${esc(x.text)}</small></span><span class="v"><span class="todo">À compléter</span></span></button>`).join('')
    + (N && !listening() ? '<div class="two"><button class="btn soft" data-act="listen">Ajouter mes achats automatiquement</button></div>' : '');
}
// Derniers messages d'ordres reçus, pour voir ce qui n'a pas été compris
const heard = () => { const l = load('trnRaw', []).slice(-6).reverse(); return `<h3>Derniers messages reçus</h3>${l.length ? l.map(x => `<div class="opt"><span>${esc(x.title || 'Trade Republic')}<small class="meta">${esc(x.text)}</small><small class="meta">${day(x.t)} à ${hm(x.t)}</small></span></div>`).join('') : '<p class="note">Aucun pour le moment.</p>'}`; };
function openListen() {
  const on = listening();
  showSheet({ kind: 'listen' }, 'Achats automatiques', `<p class="trend">${on ? '<b>Activé.</b> La Cote repère tes achats et tes ventes dans les notifications de Trade Republic.' : 'Quand Trade Republic annonce un ordre exécuté, La Cote peut le noter dans ton portefeuille.'}</p>
    <p class="note">L'accès donné par Android couvre les notifications de toutes tes applis. La Cote ne lit que celles de Trade Republic, et rien ne sort du téléphone.</p>
    <p class="note">Les achats sont ajoutés quand tu ouvres La Cote. S'il manque le nombre de parts ou le prix, elle te demande de compléter.</p>
    <button class="btn wide${on ? ' soft' : ''}" data-act="allow">${on ? "Retirer l'accès" : "Donner l'accès"}</button>
    ${on ? heard() : `<details><summary>Android refuse l'accès ?</summary><ol class="steps"><li>Essaie une première fois avec le bouton ci-dessus.</li><li>Ouvre la fiche de La Cote avec le bouton ci-dessous.</li><li>Touche les trois points en haut à droite, puis « Autoriser les paramètres restreints ».</li><li>Reviens ici et recommence.</li></ol><button class="btn wide soft" data-act="app-info">Ouvrir la fiche de La Cote</button></details>`}`);
}
// Corriger une opération rangée dans la mauvaise valeur
function openMove(id) {
  const t = tx.find(t => t.id === id); if (!t) return;
  const q = Math.abs(t.q), cash = Math.abs(t.cash) - Math.sign(t.q) * ((t.fee || 0) + (t.tax || 0));
  openComplete(id, { id, t: Date.parse(t.d), title: t.m?.[0] || `${t.q > 0 ? 'Achat' : 'Vente'} du ${day(Date.parse(t.d), { day: 'numeric', month: 'long' })}`, text: t.m?.[1] || `Rangé dans ${t.n}`, old: t, name: t.m ? Core.guess(...t.m) : '', r: { dir: Math.sign(t.q), q, price: 0, total: cash }, hits: [] });
}
function openComplete(id, x = todo.find(t => t.id === id)) {
  if (!x) return;
  const r = x.r, unit = r.price || (r.q && r.total ? r.total / r.q : 0), show = v => v ? String(+v.toFixed(6)).replace('.', ',') : '';
  showSheet({ kind: 'complete', x, v: x.hits.length === 1 ? x.hits[0] : null, unit }, x.old ? "Changer d'action" : 'Compléter', `<p class="trend"><b>${esc(x.title)}</b><br>${esc(x.text)}</p>
    <h3>Quelle valeur ?</h3><div class="chips wrap" id="tn-v"></div>
    <form class="add" id="tn-find"><input class="field" id="tn-n" autocomplete="off" placeholder="Autre valeur : nom ou ISIN" aria-label="Chercher une valeur"><button class="btn">Chercher</button></form>
    <h3>L'opération</h3><form class="grid" id="tn-form"><select class="field" id="tn-k" aria-label="Achat ou vente"><option value="1">Achat</option><option value="-1"${r.dir < 0 ? ' selected' : ''}>Vente</option></select>
      <input class="field" id="tn-q" inputmode="decimal" autocomplete="off" placeholder="Nombre de parts" aria-label="Nombre de parts" value="${show(r.q)}">
      <input class="field" id="tn-p" inputmode="decimal" autocomplete="off" placeholder="Prix par part en €" aria-label="Prix par part en euros" value="${show(unit)}">
      <input class="field" id="tn-t" inputmode="decimal" autocomplete="off" placeholder="ou montant hors frais en €" aria-label="Montant hors frais en euros" value="${unit ? '' : show(r.total)}">
      <label>Frais en €<input class="field" id="tn-f" inputmode="decimal" autocomplete="off" placeholder="0" value="${show(x.old?.fee)}"></label><label>Taxe en €<input class="field" id="tn-x" inputmode="decimal" autocomplete="off" placeholder="0" value="${show(x.old?.tax)}"></label>
      <p class="note" style="grid-column:1/-1;padding:0">Le total doit être celui écrit dans le détail de l'ordre, sur Trade Republic : <b id="tn-sum"></b></p><button class="btn">${x.old ? 'Enregistrer' : 'Ajouter au portefeuille'}</button></form>
    ${x.old ? '' : `<button class="btn wide soft" data-act="ignore" data-id="${esc(id)}">Ce n'est pas un achat ou une vente</button>`}`);
  // Les valeurs dont le cours est trop loin du prix payé ne sont pas proposées
  sheet.list = x.hits.length ? x.hits : knownValues().filter(v => v.s !== (x.old && keyOf(x.old)) && !Core.far(unit, inEuro(v.s)));
  drawValues(); fillCosts();
  const name = x.old ? x.name : Core.guess(x.title, x.text);
  if (!x.hits.length && name) { $('tn-n').value = name; findValues(name, true); }
}
// Montant hors frais, frais et taxe du formulaire. Les frais proposés suivent la saisie, sauf si on les a changés
const tnRead = () => { const n = Core.number($('tn-q').value), p = Core.number($('tn-p').value); return { n, amount: p ? n * p : Core.number($('tn-t').value), dir: +$('tn-k').value, c: { fee: Core.number($('tn-f').value) || 0, tax: Core.number($('tn-x').value) || 0 } }; };
function fillCosts() {
  const { x, v } = sheet, f = tnRead(), put = (id, y) => { $(id).value = y ? String(y).replace('.', ',') : ''; };
  if (!x.old && !sheet.ownCosts) { f.c = Core.costs(x.title + ' ' + x.text, x.r, f.dir, f.amount || 0, v?.s, Q[v?.s]?.type); put('tn-f', f.c.fee); put('tn-x', f.c.tax); }
  $('tn-sum').textContent = f.amount ? nf(Math.abs(Core.paid(f.dir, f.amount, f.c)), 2) + ' €' : '–';
}
const PLACES = { XPAR: 'Paris', Vienna: 'Vienne', London: 'Londres', Frankfurt: 'Francfort', XETRA: 'Francfort, Xetra', Milan: 'Milan', Brussels: 'Bruxelles', 'OTC Markets': 'New York, hors cote', NYSE: 'New York', NASDAQ: 'Nasdaq' };
const place = q => PLACES[q.exchDisp] || q.exchDisp || q.symbol;
async function findValues(name, quiet) {
  const cur = sheet;
  try {
    const l = (JSON.parse(await get('https://query1.finance.yahoo.com/v1/finance/search?quotesCount=10&newsCount=0&q=' + encodeURIComponent(name))).quotes || []).filter(q => q.symbol && /EQUITY|ETF|MUTUALFUND|CRYPTOCURRENCY/.test(q.quoteType));
    if (sheet !== cur) return;
    if (!l.length) return quiet || toast('Aucune valeur trouvée');
    // Paris d'abord : c'est aussi la cotation retenue lors d'un import
    sheet.list = Core.listings(l).map(q => ({ s: q.symbol, n: `${q.longname || q.shortname || q.symbol} (${place(q)})`, name: q.longname || q.shortname || q.symbol, extra: q.extra })); sheet.v = null; sheet.more = false; drawValues();
  } catch { if (!quiet) toast('Recherche impossible pour le moment'); }
}
const drawValues = () => { $('tn-v').innerHTML = sheet.list.filter(v => sheet.more || !v.extra).map(v => `<button class="chip" data-act="value" data-s="${esc(v.s)}" aria-pressed="${sheet.v?.s === v.s}">${esc(v.n)}</button>`).join('') + (!sheet.more && sheet.list.some(v => v.extra) ? '<button class="link" data-act="more-values">Voir plus</button>' : '') || '<p class="note">Cherche la valeur ci-dessous.</p>'; };
function openImport() {
  const last = load('txTime', 0);
  showSheet({ kind: 'import' }, 'Importer de Trade Republic', `<ol class="steps"><li>Ouvre Trade Republic avec le bouton ci-dessous.</li><li>Va dans ton profil, puis « Relevés » et « Export des transactions ». Les noms peuvent varier un peu.</li><li>Choisis toute la période, puis crée le fichier CSV.</li><li>Partage-le vers La Cote.</li></ol>
    <button class="btn wide" data-act="tr-export">Ouvrir Trade Republic</button><button class="btn wide soft" data-act="pick">J'ai déjà le fichier</button>
    <p class="note" style="padding-top:14px">${last ? `Dernier import le ${day(last, { day: 'numeric', month: 'long' })}. ` : ''}${listening() ? 'Tes nouveaux achats et ventes sont lus dans les notifications. Refais un import de temps en temps pour corriger les oublis.' : "Trade Republic ne permet pas de lien automatique : refais l'import après un achat ou une vente."} Rien n'est compté deux fois. Pour la courbe des espèces, seuls la date et le montant de chaque mouvement sont gardés, sur ce téléphone : ni ton IBAN, ni le nom des magasins.</p>`);
}
/* ---------- Sauvegarde ---------- */
const backupData = () => ({ watch, alerts, saved, tx, conf, symOf, alias, cash, txTime: load('txTime', 0) });
function saveBackup() {
  const text = JSON.stringify({ app: 'La Cote', v: 1, t: Date.now(), data: backupData() }), name = `la-cote-${today()}.json`;
  if (N) return N.saveFile(name, text);
  const a = document.createElement('a'); a.href = 'data:application/json;charset=utf-8,' + encodeURIComponent(text); a.download = name; a.click(); onSaved();
}
window.onSaved = () => { save('backupTime', Date.now()); toast('Sauvegarde enregistrée'); if (sheet?.kind === 'settings') openSettings(); };
function askRestore(b) {
  const d = b.data, line = (n, one, many) => `<div class="opt"><span>${n > 1 ? many : one}</span><b>${n}</b></div>`;
  showSheet({ kind: 'restore', b }, 'Restaurer', `<p class="trend">Sauvegarde du <b>${day(b.t, { day: 'numeric', month: 'long', year: 'numeric' })}</b> à ${hm(b.t)}.</p>
    ${line(d.tx.length, 'Opération du portefeuille', 'Opérations du portefeuille')}${line(d.watch.length, 'Valeur suivie', 'Valeurs suivies')}${line(d.alerts.length, 'Alerte', 'Alertes')}${line(d.saved.length, 'Article gardé', 'Articles gardés')}
    <p class="note" style="padding-top:12px">${tx.length || watch.length || alerts.length || saved.length ? `Elle remplacera ce qui est dans l'appli aujourd'hui : ${tx.length} opération${tx.length > 1 ? 's' : ''}, ${watch.length} valeur${watch.length > 1 ? 's' : ''} suivie${watch.length > 1 ? 's' : ''}, ${alerts.length} alerte${alerts.length > 1 ? 's' : ''}, ${saved.length} article${saved.length > 1 ? 's' : ''}.` : 'Tes réglages seront repris aussi.'}</p>
    <button class="btn wide" data-act="restore-ok">Restaurer</button><button class="btn wide soft" data-act="back">Annuler</button>`);
}
const takeFlows = c => { cash = Core.addFlows(cash, c); save('cash', cash); };
window.onFile = text => {
  const b = Core.backup(text); if (b) return askRestore(b);
  const l = Core.tradeRepublic(text), flows = l && Core.cashFlows(text);
  if (!l) return toast("Ce fichier n'est ni l'export CSV de Trade Republic, ni une sauvegarde de La Cote");
  const known = new Set(tx.map(t => t.id)), fresh = l.filter(t => !known.has(t.id));
  if (!fresh.length) {
    if (!flows?.flows.length) return toast(l.length ? 'Ton portefeuille est déjà à jour' : 'Aucun achat trouvé dans ce fichier');
    takeFlows(flows); if (sheet) goBack(); go('wallet'); return toast('Espèces à jour');
  }
  pending = fresh; pending.file = l; pending.flows = flows;
  const n = fresh.filter(t => t.k === 't').length, v = fresh.filter(t => t.k === 'v').length;
  showSheet({ kind: 'confirm' }, 'Vérifier avant d\'importer', `<p class="trend"><b>${n}</b> achats et ventes, <b>${v}</b> versement${v > 1 ? 's' : ''} de dividendes, sur <b>${new Set(fresh.map(t => t.i)).size}</b> valeurs.</p>`
    + fresh.filter(t => t.k === 't').sort((a, b) => a.d < b.d ? 1 : -1).slice(0, 6).map(t => `<div class="row plain"><span><span class="n">${esc(t.n)}</span><small>${t.q > 0 ? 'Achat' : 'Vente'} du ${esc(day(Date.parse(t.d), { day: 'numeric', month: 'short', year: 'numeric' }))}</small></span><span class="v">${nf(Math.abs(t.cash), 2)} €</span></div>`).join('')
    + (flows?.flows.length ? `<p class="note" style="padding-top:12px">Espèces après l'import : <b>${euro(Core.balance(Core.addFlows(cash, flows), tx).at(Date.now()))}</b>. Si ce n'est pas le montant de Trade Republic, tu pourras le corriger.</p>` : '')
    + '<button class="btn wide" data-act="import-ok">Importer</button>');
};
// "Ma position" dans la fiche d'une valeur
function renderPosition() {
  const s = sheet.s, p = wallet().held.find(p => p.key === s), notes = tx.filter(t => t.src !== 'tr' && keyOf(t) === s);
  $('d-since').hidden = !p || !Q[s];
  if (sheet.range === 'buy') $('d-since').hidden ? loadRange('1d') : showSince(true);
  $('d-pos').innerHTML = (p ? `<h3>Ma position</h3><dl class="facts"><div><dt>Quantité</dt><dd>${parts(p.q)}</dd></div><div><dt>Prix d'achat moyen</dt><dd>${p.cost > 0 ? euro(p.cost / p.q) : 'Inconnu'}</dd></div>
      <div><dt>Valeur</dt><dd>${p.value == null ? '–' : euro(p.value)}</dd></div><div><dt>Gain ou perte sans les frais</dt><dd>${p.gain == null ? '–' : gainHtml(p.gain, p.cost)}</dd></div>${p.gain != null ? `<div><dt>${sellText(p, 1)}</dt><dd>${sellNow(p, 1)}</dd></div>` : ''}</dl>` : '')
    + `<details${sheet.noting ? ' open' : ''}><summary>Noter un achat ou une vente</summary><form class="grid" id="tx-form"><select class="field" id="tx-k" aria-label="Achat ou vente"><option value="1">Achat</option><option value="-1">Vente</option></select>
      <input class="field" id="tx-d" type="date" aria-label="Date" value="${new Date().toLocaleDateString('sv')}" max="${new Date().toLocaleDateString('sv')}"><input class="field" id="tx-q" inputmode="decimal" autocomplete="off" placeholder="Nombre de parts" aria-label="Nombre de parts"><input class="field" id="tx-p" inputmode="decimal" autocomplete="off" placeholder="Prix par part en €" aria-label="Prix par part en euros"><label style="grid-column:1/-1">Frais en € (1 € par ordre, 0 pour un plan d'épargne)<input class="field" id="tx-f" inputmode="decimal" autocomplete="off" value="1"></label><button class="btn">Enregistrer</button></form>
      ${notes.map(t => `<div class="opt"><span>${t.q > 0 ? 'Achat' : 'Vente'} de ${parts(Math.abs(t.q))}<small class="meta">${day(Date.parse(t.d), { day: 'numeric', month: 'short', year: 'numeric' })}${t.src === 'tn' ? ', lu dans une notification' : ''}${t.est ? ', nombre de parts estimé' : ''}${t.fee || t.tax ? `, dont ${euro((t.fee || 0) + (t.tax || 0))} de frais et taxe` : ''}</small></span><button class="link" data-act="move-tx" data-id="${esc(t.id)}">Changer</button><button class="link" data-act="del-ask" data-id="${esc(t.id)}">Supprimer</button></div>`).join('')}</details>`;
}

/* ---------- Articles ---------- */
function parseFeed(xml, src, label) {
  const doc = new DOMParser().parseFromString(xml.trim(), 'text/xml');
  if (doc.querySelector('parsererror')) throw new Error('Fil illisible');
  const kid = (el, ...names) => { for (const n of names) for (const c of el.children) if (c.nodeName === n && c.textContent.trim()) return c.textContent.trim(); return ''; };
  const plain = s => new DOMParser().parseFromString(s, 'text/html').body.textContent.trim();
  return [...doc.querySelectorAll('item, entry')].map(el => {
    const from = kid(el, 'source');
    let title = plain(kid(el, 'title')), name = label;
    if (xml.includes('NFE/5.0') && from) { if (title.endsWith(' - ' + from)) title = title.slice(0, -from.length - 3); name = src ? label : from; }
    let img = '';
    for (const c of el.getElementsByTagName('*')) {
      const u = c.getAttribute('url');
      if (u && /^(enclosure|media:content|media:thumbnail)$/.test(c.nodeName) && !/^(audio|video)/.test(c.getAttribute('type') || '')) { img = u; break; }
    }
    const url = kid(el, 'link') || el.querySelector('link')?.getAttribute('href') || '';
    return { title, url, src: src || '', from: name, t: Math.min(Date.now(), Core.date(kid(el, 'pubDate', 'published', 'updated', 'dc:date'))), img: /^https:/.test(img) ? img : '' };
  }).filter(a => a.title && /^https?:\/\//.test(a.url));
}
const feedCache = {};
let googlePause = 0;
async function getFeed(url) {
  if (!url.startsWith('https://news.google.com/')) return get(url);
  const c = feedCache[url];
  if (c && Date.now() - c.t < 9e5) return c.x;
  if (Date.now() < googlePause) { if (c) return c.x; throw new Error('En pause'); }
  try { const x = await get(url); feedCache[url] = { t: Date.now(), x }; return x; }
  catch (e) { if (/429|503/.test(e.message)) googlePause = Date.now() + 12e5; if (c) return c.x; throw e; }
}
async function fetchNews() {
  const src = activeSources(), res = await Promise.allSettled(src.map(async s => parseFeed(await getFeed(s[2]), s[0], s[1]).slice(0, 40)));
  newsFail = src.filter((s, i) => res[i].status === 'rejected').map(s => s[1]);
  const ok = res.filter(r => r.status === 'fulfilled').map(r => r.value);
  // Un fil en panne garde ses anciens articles
  const kept = news.list.filter(a => src.some((s, i) => s[0] === a.src && res[i].status === 'rejected'));
  if (ok.length || !src.length) { news = { t: Date.now(), list: Core.merge([...ok, kept], 300) }; save('news', news); }
}
// Articles déjà chargés qui citent une des valeurs
const local = kws => news.list.filter(a => kws.some(k => Core.mentions(a.title, k)));
const yahooNews = s => get('https://feeds.finance.yahoo.com/rss/2.0/headline?region=US&lang=en-US&s=' + encodeURIComponent(s)).then(x => parseFeed(x, '', 'Yahoo Finance (anglais)'));
async function stockNews(s) {
  const kw = Core.keyword(nameOf(s)), special = NAMES[s] && !s.endsWith('-EUR'), near = local([kw]);
  try { return [...near, ...parseFeed(await getFeed(gnews(special ? `${kw} bourse when:7d` : `"${kw}" (bourse OR action OR cours) when:14d`)), '', 'Google Actualités')]; }
  catch { try { return [...near, ...await yahooNews(s)]; } catch (e) { if (near.length) return near; throw e; } }
}
async function fetchMine() {
  const kws = watch.map(w => Core.keyword(w.n)), groups = [], lists = [local(kws)];
  let failed = false;
  // Plusieurs valeurs par demande, pour ne pas être bloqué par Google
  for (let i = 0; i < kws.length; i += 6) groups.push(kws.slice(i, i + 6));
  for (const g of groups) try { lists.push(parseFeed(await getFeed(gnews(`(${g.map(k => `"${k}"`).join(' OR ')}) (bourse OR action) when:7d`)), '', 'Google Actualités')); } catch { failed = true; }
  if (failed) for (const x of await Promise.allSettled(watch.slice(0, 10).map(w => yahooNews(w.s)))) if (x.status === 'fulfilled') lists.push(x.value.slice(0, 10));
  if (lists.some(l => l.length)) mine = { t: Date.now(), list: Core.merge(lists, 150) };
  else if (watch.length && failed) toast('Articles indisponibles pour le moment');
}

/* ---------- Affichage ---------- */
function row(s, name) {
  const q = Q[s], p = q && Core.pct(q.p, q.prev);
  return `<button class="row" data-act="open" data-s="${esc(s)}"><span><span class="n">${esc(name)}</span><small>${status(q)}</small></span>
    ${q ? path(q.pts, 68, 30, 3, q) || '<span></span>' : '<span></span>'}<span class="v">${price(q?.p)}<span class="${cls(p)}">${p == null ? '' : signed(p) + ' %'}</span></span></button>`;
}
function renderMarkets() {
  const h = conf.hero, q = Q[h], p = q && Core.pct(q.p, q.prev);
  $('tab-markets').innerHTML = `<button class="hero" data-act="open" data-s="${esc(h)}"><span class="n">${esc(nameOf(h))}${q ? ' · ' + status(q) : ''}</span>
    <span class="big"><b>${price(q?.p)}</b><span class="chg ${cls(p)}">${p == null ? 'Chargement…' : signed(p) + ' %'}</span></span>${q ? path(q.pts, 360, 92, 4, q) : ''}</button>`
    + GROUPS.map(([g, l]) => `<h3>${g}</h3>` + l.filter(x => x[0] !== h).map(x => row(...x)).join('')).join('')
    + `<p class="note" style="padding-top:16px">Cours Yahoo Finance, parfois en retard de 15 minutes. Pointillés : clôture de la veille.</p>`;
}
function renderWatch() {
  const list = [...watch], pc = w => Core.pct(Q[w.s]?.p, Q[w.s]?.prev) ?? -1e9;
  if (conf.sort === 'up') list.sort((a, b) => pc(b) - pc(a));
  if (conf.sort === 'down') list.sort((a, b) => pc(a) - pc(b));
  if (conf.sort === 'name') list.sort((a, b) => a.n.localeCompare(b.n));
  const opts = [['mine', "Ordre d'ajout"], ['up', 'Plus fortes hausses'], ['down', 'Plus fortes baisses'], ['name', 'Nom']];
  const ideas = IDEAS.filter(i => !watch.some(w => w.s === i[0]));
  $('tab-watch').innerHTML = (watch.length
    ? `<h3>Mes valeurs<select id="sort" aria-label="Trier">${opts.map(o => `<option value="${o[0]}"${conf.sort === o[0] ? ' selected' : ''}>${o[1]}</option>`).join('')}</select></h3>` + list.map(w => row(w.s, w.n)).join('')
      + '<button class="more" data-act="search">Ajouter une valeur</button>'
    : `<div class="empty"><strong>Aucune valeur suivie</strong>Cherche une action, un ETF ou une crypto, ou touche un nom pour l'ajouter.</div>
       <button class="more" data-act="search">Chercher une valeur</button>`)
    + (watch.length < 4 ? `<div class="chips wrap">${ideas.map(i => `<button class="chip" data-act="follow" data-s="${esc(i[0])}" data-n="${esc(i[1])}">${esc(i[1])}</button>`).join('')}</div>` : '')
    + '<h3>Alertes</h3>' + (alerts.length ? alerts.map(alertRow).join('') : `<p class="note">Ouvre la fiche d'une valeur pour être prévenu quand elle atteint un prix ou bouge beaucoup.</p>`);
}
function alertRow(a) {
  const f = load('fired', {})[a.id];
  return `<div class="opt"><span><button data-act="open" data-s="${esc(a.s)}">${esc(a.n)} ${a.op === '%' ? 'bouge de' : a.op === '>' ? 'monte à' : 'descend à'} <b>${a.op === '%' ? a.p.toLocaleString('fr-FR') + ' % dans la journée' : price(a.p) + ' ' + esc(unit(a.c))}</b></button>
    <small class="meta">${f ? `Atteint ${sameDay(f.t) ? 'à ' + hm(f.t) : 'le ' + day(f.t)} (${price(f.p)})${a.op === '%' ? ', active chaque jour' : ''}` : a.op === '%' ? 'Active chaque jour' : 'En attente'}</small></span><button class="link" data-act="del-alert" data-id="${esc(a.id)}">Supprimer</button></div>`;
}
const arts = {};
function article(a, tags = true) {
  arts[a.url] = a;
  const on = saved.some(x => x.url === a.url), u = esc(a.url);
  const w = tags && watch.find(w => Core.mentions(a.title, Core.keyword(w.n))), p = w && Core.pct(Q[w.s]?.p, Q[w.s]?.prev);
  return `<article class="art${read.includes(a.url) ? ' read' : ''}"><button class="go" data-act="read" data-u="${u}">${esc(a.title)}</button>
    ${a.img ? `<img src="${esc(a.img)}" alt="" loading="lazy">` : '<span></span>'}
    <div class="foot"><span class="meta">${esc(a.from)}${a.t ? ' · ' + ago(a.t) : ''}</span>
    ${w ? `<button class="tag" data-act="open" data-s="${esc(w.s)}">${esc(Core.keyword(w.n))} <span class="${cls(p)}">${p == null ? '' : signed(p) + ' %'}</span></button>` : ''}
    <button class="ic" data-act="share" data-u="${u}" aria-label="Partager"><svg viewBox="0 0 24 24"><path d="M12 15V4M8 7.5L12 4l4 3.5M6 11v8h12v-8"/></svg></button>
    <button class="ic${on ? ' on' : ''}" data-act="keep" data-u="${u}" aria-pressed="${on}" aria-label="Garder l'article"><svg viewBox="0 0 24 24"><path d="M7 4h10v16l-5-4-5 4z"/></svg></button></div></article>`;
}
const match = (list, id) => { const k = Core.fold($(id).value.trim()); return k ? list.filter(a => Core.fold(a.title + ' ' + a.from).includes(k)) : list; };
function renderNews() {
  const src = activeSources();
  if (!['all', 'mine'].includes(filter) && !src.some(s => s[0] === filter)) filter = 'all';
  const x = $('news-chips').scrollLeft;
  $('news-chips').innerHTML = [['all', 'Tout'], ['mine', 'Mes valeurs'], ...src].map(s => `<button class="chip" data-act="filter" data-f="${esc(s[0])}" aria-pressed="${filter === s[0]}">${esc(s[1])}</button>`).join('');
  $('news-chips').scrollLeft = x;
  const base = filter === 'mine' ? mine.list : news.list.filter(a => src.some(s => s[0] === a.src) && (filter === 'all' || a.src === filter));
  const list = match(base, 'news-q');
  const none = filter === 'mine' && !watch.length ? "<strong>Aucune valeur suivie</strong>Ajoute des valeurs dans l'onglet Suivi pour voir leurs articles ici."
    : busy ? 'Chargement des articles…' : !src.length ? '<strong>Aucun fil activé</strong>Active des sources dans les réglages.' : base.length ? 'Aucun article ne correspond.' : '<strong>Aucun article</strong>Vérifie ta connexion, puis actualise.';
  $('news-list').innerHTML = (newsFail.length && filter !== 'mine' ? `<p class="note">Indisponible pour le moment : ${esc(newsFail.join(', '))}.</p>` : '')
    + (list.length ? list.slice(0, shown).map(a => article(a)).join('') + (list.length > shown ? '<button class="more" data-act="more">Voir plus d\'articles</button>' : '') : `<div class="empty">${none}</div>`);
}
function renderSaved() {
  const list = match(saved, 'saved-q');
  $('saved-q').hidden = !saved.length;
  $('saved-list').innerHTML = list.length ? list.map(a => article(a)).join('') : `<div class="empty">${saved.length ? 'Aucun article ne correspond.' : "<strong>Aucun article gardé</strong>Touche le marque-page sous un article de l'onglet Actu pour le retrouver ici."}</div>`;
}
const TABS = { markets: ['Marchés', renderMarkets], watch: ['Suivi', renderWatch], wallet: ['Portefeuille', renderWallet], news: ['Actu', renderNews], saved: ['Articles gardés', renderSaved] };
function render() {
  TABS[tab][1]();
  $('title').textContent = TABS[tab][0];
  const t = tab === 'news' ? (filter === 'mine' ? mine.t : news.t) : quoteTime, bad = offline && tab !== 'news' && tab !== 'saved';
  $('stamp').className = bad ? 'bad' : '';
  $('stamp').textContent = tab === 'saved' ? '' : bad ? 'Connexion impossible' + (t ? `, cours de ${sameDay(t) ? hm(t) : day(t)}` : '') : !t ? '' : tab === 'watch' && allShut(watch.map(w => w.s)) || tab === 'wallet' && who !== 'bot' && allShut(wallet().held.map(p => p.key), live) ? 'Marché fermé' : 'À jour à ' + hm(t);
}
function go(t) {
  tab = t; shown = 40;
  for (const k in TABS) $('tab-' + k).hidden = k !== t;
  document.querySelectorAll('#nav button').forEach(b => b.dataset.tab === t ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  render(); scrollTo(0, 0);
  if (t === 'news' && Date.now() - news.t > 3e5) refresh();
}
let busy = false;
async function refresh(manual) {
  if (busy) return;
  busy = true; $('refresh').classList.add('busy');
  if (tab === 'news') renderNews();
  try {
    await resolveSymbols();
    const jobs = [fetchQuotes(allSymbols())];
    if (manual && who === 'bot' && tab === 'wallet') jobs.push(loadBot(true));
    if (tab === 'news' || manual || Date.now() - news.t > 9e5) jobs.push(filter === 'mine' && tab === 'news' ? fetchMine() : fetchNews());
    await Promise.allSettled(jobs);
  } finally { busy = false; $('refresh').classList.remove('busy'); }
  if (walletSymbols().some(s => !Q[s])) await fetchQuotes(walletSymbols());
  await fetchExchange();
  takeTrades(); share(); render();
  if (alerts.length && N) N.checkAlerts();
  if (manual && offline) toast('Connexion impossible. Les derniers cours connus restent affichés.');
}
let toastTimer;
function toast(m) { $('toast').textContent = m; $('toast').hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').hidden = true, 3500); }

/* ---------- Panneaux : fiche, recherche, réglages ---------- */
function showSheet(kind, title, body, actions = '') {
  sheet = { ...kind, last: sheet?.last || document.activeElement };
  $('sheet-title').textContent = title; $('sheet-actions').innerHTML = actions; $('sheet-body').innerHTML = body;
  $('sheet').hidden = false; $('sheet').scrollTop = 0; document.body.style.overflow = 'hidden';
}
window.goBack = () => {
  if (sheet) { const l = sheet.last; sheet = null; $('sheet').hidden = true; document.body.style.overflow = ''; render(); l?.isConnected && l.focus({ preventScroll: true }); return true; }
  if (tab !== 'markets') { go('markets'); return true; }
  return false;
};
const RANGES = [['1d', '1 j', '5m'], ['5d', '5 j', '30m'], ['1mo', '1 mois', '1d'], ['1y', '1 an', '1d'], ['5y', '5 ans', '1wk']];
const starBtn = s => { const on = watch.some(w => w.s === s); return `<button class="ic${on ? ' on' : ''}" data-act="star" aria-pressed="${on}" aria-label="Suivre cette valeur"><svg viewBox="0 0 24 24"><path d="M12 4l2.5 5.2 5.7.8-4.1 4 1 5.6L12 17l-5.1 2.6 1-5.6-4.1-4 5.7-.8z"/></svg></button>`; };
window.openSymbol = (s, name, r) => {
  const n = NAMES[s] || watch.find(w => w.s === s)?.n || name || nameOf(s);
  showSheet({ kind: 'stock', s, n, range: '1d' }, n, `<div id="d-price" class="price"></div><div id="d-chart" class="chart" role="img"></div>
    <div class="ranges"><button class="chip full" id="d-since" data-act="range" data-r="buy" hidden>Depuis mon achat</button>${RANGES.map(r => `<button class="chip" data-act="range" data-r="${r[0]}">${r[1]}</button>`).join('')}</div><div id="d-buy"></div><div id="d-facts"></div><div id="d-pos"></div><div id="d-views"></div>
    <h3>Alertes</h3><form class="add" id="alert-form"><select class="field" id="alert-k" aria-label="Type d'alerte"><option value="price">Atteint un prix</option><option value="%">Bouge dans la journée</option></select><input class="field" id="alert-price" inputmode="decimal" autocomplete="off" placeholder="Prix à atteindre" aria-label="Prix à atteindre"><button class="btn">Me prévenir</button></form><div id="d-alerts"></div>
    <h3>Articles</h3><div id="d-news"><p class="note">Chargement…</p></div>`, starBtn(s));
  renderAlerts(); renderPosition(); loadRange(r === 'buy' && !$('d-since').hidden ? r : '1d');
  stockNews(s).then(l => { if (sheet?.s !== s) return; l = Core.merge([l], 25); $('d-news').innerHTML = l.length ? l.map(a => article(a, false)).join('') : '<p class="note">Aucun article récent.</p>'; })
    .catch(() => { if (sheet?.s === s) $('d-news').innerHTML = '<p class="note">Articles indisponibles. Vérifie ta connexion.</p>'; });
};
const renderAlerts = () => { $('d-alerts').innerHTML = alerts.filter(a => a.s === sheet.s).map(alertRow).join('') + '<p class="note">Vérifié toutes les 15 minutes environ, même appli fermée.</p>'; };
async function loadRange(r, quiet) {
  const cur = sheet; cur.range = r;
  document.querySelectorAll('.ranges .chip').forEach(b => b.setAttribute('aria-pressed', b.dataset.r === r));
  if (r === 'buy') return showSince();
  if (!quiet) { drawPrice(r === '1d' ? Q[cur.s] : null); $('d-chart').innerHTML = '<svg></svg>'; }
  try {
    const x = JSON.parse(await get(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(cur.s)}?range=${r}&interval=${RANGES.find(z => z[0] === r)[2]}`));
    if (sheet !== cur || cur.range !== r) return;
    const q = Core.quote(cur.s, x.chart.result[0]);
    cur.q = q; drawPrice(q); drawChart(q, r);
  } catch (e) {
    if (sheet === cur && cur.range === r && !quiet) $('d-chart').innerHTML = '<p class="note">Courbe indisponible. Vérifie ta connexion, puis choisis à nouveau une période.</p>';
  }
}
// Période "Depuis mon achat" : prix d'une part en euros, comparé au prix d'achat moyen
function showSince(quiet) {
  const p = wallet().held.find(p => p.key === sheet.s), box = $('d-chart'), note = t => { box.innerHTML = `<p class="note">${t}</p>`; };
  if (!p) return;
  loadHistory();
  const q = histReady() && sinceBuy(p, series());
  if (!q) { if (!quiet) { sheet.q = null; drawPrice(Q[sheet.s], { p: inEuro(sheet.s), prev: p.cost > 0 ? p.cost / p.q : null, c: 'EUR' }); } return note(histFail ? 'Courbe indisponible pour le moment. Vérifie ta connexion.' : 'Chargement de la courbe…'); }
  if (!q.pts.length) { sheet.q = null; return note("Pas d'historique de cours pour cette valeur."); }
  sheet.q = q; drawPrice(live(sheet.s), q); drawChart(q, 'buy');
}
// top : prix du haut, s'il diffère du cours habituel
function drawPrice(q, top = q) {
  if (!q) return;
  const d = top.prev == null ? 0 : top.p - top.prev, p = Core.pct(top.p, top.prev), secret = conf.hide && sheet.range === 'buy', over = { buy: p == null ? '' : ' par rapport à ton prix d\'achat', '1d': '', '5d': ' sur 5 jours', '1mo': ' sur 1 mois', '1y': ' sur 1 an', '5y': ' sur 5 ans' }[sheet.range];
  $('d-price').innerHTML = `<div class="big"><b>${price(top.p)}</b><span class="meta">${esc(q.type === 'INDEX' ? 'points' : unit(top.c))}</span></div>
    <div class="big"><span class="chg ${cls(p)}">${p == null ? '' : `${secret ? '' : signed(d, Math.abs(top.p) < 10 ? 4 : 2) + ' '}(${signed(p)} %)`}</span><span class="meta">${over}</span></div>
    <p class="state">${isShut(q) ? `<span class="shut">Marché fermé</span> Le cours ne bouge plus depuis ${sameDay(q.t * 1e3) ? hm(q.t * 1e3) : 'le ' + day(q.t * 1e3)}.` : status(q)}</p>`;
  const span = (label, lo, hi) => lo == null || hi == null || hi <= lo ? '' : `<div class="span"><span class="meta">${label}</span><span class="bar"><i style="left:${Math.max(0, Math.min(100, (q.p - lo) / (hi - lo) * 100)).toFixed(1)}%"></i></span><div><span>${price(lo)}</span><span>${price(hi)}</span></div></div>`;
  const day1 = Q[sheet.s] || (sheet.range === '1d' ? q : null);
  const facts = [['Clôture de la veille', day1 ? price(day1.prev) : ''], ['Volume du jour', q.vol ? q.vol.toLocaleString('fr-FR') : ''], ['Place de cotation', q.ex], ['Code', sheet.s]].filter(f => f[1]);
  if (/^(EQUITY|ETF|CRYPTOCURRENCY|MUTUALFUND)$/.test(q.type) && !$('d-buy').innerHTML) $('d-buy').innerHTML = '<button class="btn wide" data-act="buy">Acheter sur Trade Republic</button>';
  if (q.type === 'EQUITY' && !sheet.views) { sheet.views = true; loadViews(q); }
  $('d-facts').innerHTML = span('Plus bas et plus haut du jour', q.lo, q.hi) + span('Plus bas et plus haut sur 1 an', q.lo52, q.hi52)
    + `<dl class="facts">${facts.map(f => `<div><dt>${f[0]}</dt><dd>${esc(f[1])}</dd></div>`).join('')}</dl>`;
}
/* ---------- Avis : analystes et grands investisseurs ---------- */
async function loadViews(q) {
  const cur = sheet, s = cur.s, us = !/\./.test(s) && q.c === 'USD';
  $('d-views').innerHTML = '<div id="v-next"></div><h3>Avis des analystes</h3><div id="v-banks"><p class="note">Chargement…</p></div><h3>Grands investisseurs</h3><div id="v-pros"><p class="note">'
    + (us ? 'Chargement…' : "Ils ne déclarent publiquement que leurs actions cotées aux États-Unis.") + '</p></div><div id="v-boss"></div>';
  const put = (id, html) => { if (sheet === cur) $(id).innerHTML = html; };
  getCrumb('https://query1.finance.yahoo.com/v10/finance/quoteSummary/' + encodeURIComponent(s) + '?modules=financialData,recommendationTrend,upgradeDowngradeHistory,calendarEvents,insiderTransactions')
    .then(t => {
      const x = JSON.parse(t).quoteSummary.result[0];
      put('v-next', nextHtml(x)); put('v-banks', banksHtml(x, q)); put('v-boss', bossHtml(x));
      if (q.c !== 'USD' || !x.upgradeDowngradeHistory?.history?.length) return analystNews(cur, put);
    })
    .catch(e => put('v-banks', `<p class="note">${/404/.test(e.message) ? 'Aucun analyste ne suit cette action.' : 'Avis indisponibles pour le moment.'}</p>`));
  if (us) get('https://www.dataroma.com/m/stock.php?sym=' + encodeURIComponent(s.replace('-', '.')))
    .then(t => put('v-pros', prosHtml(t))).catch(() => put('v-pros', '<p class="note">Informations indisponibles pour le moment.</p>'));
}
function banksHtml(x, q) {
  const f = x.financialData || {}, t = x.recommendationTrend?.trend?.find(t => t.period === '0m') || {};
  const parts = [['Acheter', (t.strongBuy || 0) + (t.buy || 0), 'up'], ['Garder', t.hold || 0, 'mid'], ['Vendre', (t.sell || 0) + (t.strongSell || 0), 'down']], n = parts.reduce((a, p) => a + p[1], 0);
  const mean = f.targetMeanPrice?.raw, lo = f.targetLowPrice?.raw, hi = f.targetHighPrice?.raw, gap = mean && Core.pct(mean, q.p), u = esc(unit(f.financialCurrency || q.c));
  // Objectif comparable au cours seulement dans la même devise
  const same = !f.financialCurrency || f.financialCurrency === q.c;
  if (!n && !mean) return '<p class="note">Aucun analyste ne suit cette action.</p>';
  // Yahoo donne ces objectifs en dollars : affichés seulement si l'action est cotée en dollars
  const last = Core.banks(x.upgradeDowngradeHistory?.history, Date.now() / 1e3), tr = Core.trend(x.recommendationTrend?.trend);
  return (n ? `<div class="votes" role="img" aria-label="${parts.map(p => p[0] + ' ' + p[1]).join(', ')}">${parts.filter(p => p[1]).map(p => `<i class="${p[2]}" style="flex:${p[1]}"></i>`).join('')}</div>
    <div class="votes-l">${parts.map(p => `<span><b>${p[1]}</b> ${p[0].toLowerCase()}</span>`).join('')}</div>` : '')
    + (tr ? `<p class="trend"><b class="${cls(tr.dir)}">${tr.dir > 0 ? 'Plus positifs' : tr.dir < 0 ? 'Moins positifs' : 'Avis stables'}</b> ${tr.dir ? "qu'il y a" : 'depuis'} 3 mois : ${tr.now} % conseillent d'acheter${tr.now === tr.old ? '' : `, contre ${tr.old} %`}.</p>` : '')
    + (mean && same ? `<dl class="facts"><div><dt>Objectif de prix moyen</dt><dd>${price(mean)} ${u} <span class="${cls(gap)}">${signed(gap)} %</span></dd></div><div><dt>Du plus prudent au plus optimiste</dt><dd>${price(lo)} à ${price(hi)}</dd></div></dl>` : '')
    + last.map((h, i) => `<div class="row plain"${i > 5 ? ' hidden' : ''}><span><span class="n">${esc(h.firm)}</span><small>${day(h.epochGradeDate * 1e3, { day: 'numeric', month: 'short', year: 'numeric' })}</small></span><span class="v">${esc(Core.grade(h.toGrade))}${h.currentPriceTarget && q.c === 'USD' ? `<span>objectif ${price(h.currentPriceTarget)}${h.priorPriceTarget && h.priorPriceTarget !== h.currentPriceTarget ? `, avant ${price(h.priorPriceTarget)}` : ''}</span>` : ''}</span></div>`).join('')
    + (last.length > 6 ? `<button class="more" data-act="all-banks">Voir tous les avis (${last.length})</button>` : '') + '<div id="v-press"></div>'
    + '<p class="note">Source : Yahoo Finance. Les analystes se trompent souvent, à croiser avec tes propres recherches.</p>';
}
function nextHtml(x) {
  const e = x.calendarEvents?.earnings, d = e?.earningsDate?.[0]?.fmt, t = d && Date.parse(d);
  if (!t || t < Date.now() - 864e5) return '';
  const n = Math.max(0, Math.ceil((t - Date.now()) / 864e5));
  return `<dl class="facts"><div class="full"><dt>Prochains résultats de l'entreprise</dt><dd>${day(t, { day: 'numeric', month: 'long', year: 'numeric' })}<span class="meta">${n ? `Dans ${n} jour${n > 1 ? 's' : ''}` : "Aujourd'hui"}${e.isEarningsDateEstimate ? ', date estimée' : ''}. Le cours bouge souvent beaucoup ce jour-là.</span></dd></div></dl>`;
}
function bossHtml(x) {
  const l = Core.insiders(x.insiderTransactions?.transactions, Date.now() / 1e3);
  if (!l.length) return '';
  const up = l.filter(t => t.dir > 0).length, down = l.length - up, title = s => s.replace(/[()]/g, '').toLowerCase().replace(/(^|[\s'-])\p{L}/gu, c => c.toUpperCase());
  return `<h3>Dirigeants de l'entreprise</h3><p class="trend">Sur 6 mois : <b>${up}</b> achat${up > 1 ? 's' : ''} et <b>${down}</b> vente${down > 1 ? 's' : ''}.</p>`
    + l.slice(0, 5).map(t => `<div class="row plain"><span><span class="n">${esc(title(t.who))}</span><small>${esc(Core.job(t.job))}, ${day(t.t * 1e3, { day: 'numeric', month: 'short', year: 'numeric' })}</small></span><span class="${cls(t.dir)} mv">${t.dir > 0 ? 'A acheté' : 'A vendu'}${t.n ? ` ${t.n.toLocaleString('fr-FR')} actions` : ''}</span></div>`).join('')
    + '<p class="note">Une vente est souvent prévue à l\'avance et ne veut pas dire grand-chose. Un achat est plus parlant.</p>';
}
// Sans avis détaillés banque par banque (actions françaises), on montre les articles qui en parlent
async function analystNews(cur, put) {
  try {
    const kw = Core.keyword(cur.n), l = parseFeed(await getFeed(gnews(`"${kw}" ("objectif de cours" OR analystes OR recommandation) when:60d`)), '', 'Google Actualités');
    const keep = Core.merge([l.filter(a => Core.mentions(a.title, kw) && Core.aboutAnalysts(a.title))], 8);
    if (keep.length && sheet === cur && $('v-press')) put('v-press', '<h3>Les banques dans la presse</h3>' + keep.map(a => article(a, false)).join(''));
  } catch { /* le reste des avis suffit */ }
}
function prosHtml(html) {
  const rows = [...new DOMParser().parseFromString(html, 'text/html').querySelectorAll('table#grid tbody tr')].map(r => ({ who: r.querySelector('.firm')?.textContent.trim(), part: r.children[2]?.textContent.trim(), move: Core.move(r.children[3]?.textContent) })).filter(r => r.who);
  if (!rows.length) return '<p class="note">Aucun grand investisseur suivi ne détient cette action.</p>';
  return rows.slice(0, 10).map(r => `<div class="row plain"><span><span class="n">${esc(r.who)}</span><small>${esc(r.part.replace('.', ','))} % de son portefeuille</small></span><span class="${cls(r.move.dir)} mv">${esc(r.move.text)}</span></div>`).join('')
    + `<p class="note">${rows.length > 10 ? `Et ${rows.length - 10} autres. ` : ''}Source : Dataroma, déclarations trimestrielles publiées avec jusqu'à 45 jours de retard.</p>`;
}

/* ---------- Trade Republic ---------- */
// Code ISIN trouvé chez LS Exchange ou Euronext, gardé seulement si Yahoo confirme qu'il désigne la même valeur
async function findIsin(s, n) {
  const known = load('isin', {});
  if (known[s]) return known[s];
  const seen = new Set();
  for (const w of [s.split('.')[0], Core.keyword(n)]) {
    // LS Exchange d'abord : il connaît aussi les actions étrangères
    const l = (await Promise.allSettled([LSX + '.lstc/instrument/search/main?localeId=2&q=', 'https://live.euronext.com/en/instrumentSearch/searchJSON?q='].map(async u => JSON.parse(await get(u + encodeURIComponent(w)))))).flatMap(r => r.value || []).filter(x => !x.categorySymbol || /^(STK|ETF|FND|ETC)$/.test(x.categorySymbol));
    for (const isin of [...new Set(l.map(x => x.isin).filter(i => /^[A-Z]{2}[A-Z0-9]{9}\d$/.test(i)))].slice(0, 5)) {
      if (seen.has(isin)) continue;
      seen.add(isin);
      const y = JSON.parse(await get('https://query1.finance.yahoo.com/v1/finance/search?quotesCount=8&newsCount=0&q=' + isin));
      if ((y.quotes || []).some(q => q.symbol === s)) { known[s] = isin; save('isin', known); return isin; }
    }
  }
  return '';
}
async function buy(d, b) {
  const { s, n } = sheet;
  b.disabled = true; b.textContent = 'Ouverture…';
  let isin = '';
  try { if (sheet.q?.type !== 'CRYPTOCURRENCY') isin = await findIsin(s, n); } catch { /* on ouvrira avec le nom */ }
  b.disabled = false; b.textContent = 'Acheter sur Trade Republic';
  toast((isin ? 'Code ' + isin : 'Nom') + ' copié : colle-le dans la recherche si besoin');
  if (N) N.tradeRepublic(isin, isin || Core.keyword(n));
}
function drawChart(q, r) {
  const box = $('d-chart'), W = box.clientWidth || 360, H = 240, L = 16, R = 62, T = 48, B = 24, pts = q.pts, buy = r === 'buy', based = buy || r === '1d';
  if (pts.length < 2) { box.innerHTML = '<p class="note">Pas encore assez de cours pour tracer la courbe.</p>'; return; }
  const v = pts.map(p => p[1]).concat(based && q.prev ? q.prev : [], buy ? pts.map(p => p[3]).filter(Boolean) : []), lo = Math.min(...v), hi = Math.max(...v), k = (hi - lo) || 1;
  // Sur 1 jour, l'axe couvre toute la séance ; ailleurs, les jours fermés sont sautés
  const t0 = pts[0][0], day1 = r === '1d', t1 = day1 ? Math.max(q.end > t0 ? q.end : 0, pts.at(-1)[0]) : 0;
  const X = i => L + (W - L - R) * (day1 ? (pts[i][0] - t0) / (t1 - t0) : i / (pts.length - 1)), Y = x => T + (H - T - B) * (1 - (x - lo) / k);
  const long = pts.at(-1)[0] - pts[0][0] > 200 * 86400, short = pts.at(-1)[0] - pts[0][0] < 86400;
  const when = t => { t *= 1e3; return buy ? short ? hm(t) : day(t, long ? { month: 'short', year: 'numeric' } : undefined) : r === '1d' ? hm(t) : r === '5d' ? day(t, { weekday: 'short', day: 'numeric' }) : r === '1mo' ? day(t) : day(t, { month: 'short', year: 'numeric' }); };
  const full = (t, close) => buy ? day(t * 1e3, { day: 'numeric', month: 'short', year: 'numeric' }) + (close ? '' : ' à ' + hm(t * 1e3)) : r === '1d' ? hm(t * 1e3) : r === '5d' ? day(t * 1e3) + ' ' + hm(t * 1e3) : day(t * 1e3, { day: 'numeric', month: 'short', year: 'numeric' });
  const grid = [lo, (lo + hi) / 2, hi].map(g => `<path d="M${L} ${Y(g)}H${W - R}" stroke="var(--line)" stroke-width="1"/><text x="${W - R + 6}" y="${Y(g) + 4}">${price(g)}</text>`).join('');
  // Depuis l'achat : la ligne du prix payé change de niveau à chaque nouvel achat
  const paid = buy ? pts.map((p, i) => p[3] ? (i && pts[i - 1][3] ? `H${X(i).toFixed(1)}V` : `M${X(i).toFixed(1)} `) + Y(p[3]).toFixed(1) : '').join('') : '';
  const base = based && q.prev ? `<path fill="none" d="${paid || `M${L} ${Y(q.prev)}H${W - R}`}" stroke="var(--mute)" stroke-width="${buy ? 1.6 : 1}" stroke-dasharray="${buy ? '5 4' : '2 4'}"/>` : '';
  // Un rond à chaque achat
  const dots = [...new Set((q.buys || []).map(t => Math.max(0, pts.findIndex(p => p[0] >= t))))].map(i => `<circle cx="${X(i).toFixed(1)}" cy="${Y(pts[i][1]).toFixed(1)}" r="4.5" fill="var(--bg)" stroke="var(--ink)" stroke-width="2"/>`).join('');
  const mid = Math.floor((pts.length - 1) / 2);
  const xs = day1 ? [[L, 'start', t0], [(L + W - R) / 2, 'middle', (t0 + t1) / 2], [W - R, 'end', t1]] : [[L, 'start', t0], [X(mid), 'middle', pts[mid][0]], [W - R, 'end', pts.at(-1)[0]]];
  box.setAttribute('aria-label', `Courbe de ${sheet.n}, de ${price(pts[0][1])} à ${price(pts.at(-1)[1])}`);
  box.innerHTML = `<svg viewBox="0 0 ${W} ${H}">${grid}${base}<path class="${cls(q.p - q.prev)}" stroke-width="2" d="${pts.map((p, i) => (i ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(p[1]).toFixed(1)).join('')}"/>
    ${xs.map(x => `<text x="${x[0].toFixed(1)}" y="${H - 5}" text-anchor="${x[1]}">${esc(when(x[2]))}</text>`).join('')}${dots}<g id="cross"></g></svg><div class="tip" hidden></div>${buy ? `<div class="keys">${q.prev ? `<span><i class="alt"></i>Prix d'achat${q.buys.length > 1 ? ' moyen' : ''}${conf.hide ? '' : ' : ' + euro(q.prev)}</span>` : ''}<span><i class="dot"></i>${q.buys.length > 1 ? 'Tes achats' : 'Ton achat'}</span></div>` : ''}`;
  const tip = box.querySelector('.tip'), cross = box.querySelector('#cross');
  const move = e => {
    const x = e.clientX - box.getBoundingClientRect().left;
    let i = 0; for (let j = 1; j < pts.length; j++) if (Math.abs(X(j) - x) < Math.abs(X(i) - x)) i = j;
    cross.innerHTML = `<path d="M${X(i)} ${T}V${H - B}" stroke="var(--mute)" stroke-width="1"/><circle cx="${X(i)}" cy="${Y(pts[i][1])}" r="4.5" fill="var(--accent)" stroke="var(--bg)" stroke-width="2"/>`;
    // Même référence que le pourcentage du haut : veille, début de la période, ou prix moyen payé à ce moment-là
    const g = Core.pct(pts[i][1], buy && pts[i][3] || (q.prev ?? pts[0][1]));
    tip.innerHTML = `${price(pts[i][1])} <b class="${cls(g)}">${signed(g)} %</b><small>${esc(full(pts[i][0], pts[i][2]))}${buy && !i ? ', ton achat' : ''}</small>`; tip.hidden = false;
    tip.style.left = Math.max(8, Math.min(W - tip.offsetWidth - 8, X(i) - tip.offsetWidth / 2)) + 'px';
  };
  const out = () => { cross.innerHTML = ''; tip.hidden = true; };
  box.onpointerdown = move; box.onpointermove = move; box.onpointercancel = out;
  box.onpointerleave = e => { if (e.pointerType === 'mouse') out(); };
  box.hideTip = out;
}
function openSearch() {
  showSheet({ kind: 'search' }, 'Chercher une valeur', '<input class="field" id="find" type="search" autocomplete="off" placeholder="Nom ou code : Airbus, NVDA, CW8…" aria-label="Nom ou code"><div id="found"></div>');
  $('find').focus();
}
let findTimer;
function find(v) {
  clearTimeout(findTimer);
  v = v.trim();
  if (v.length < 2) { $('found').innerHTML = ''; return; }
  findTimer = setTimeout(async () => {
    const still = () => sheet?.kind === 'search' && $('find').value.trim() === v;
    try {
      const l = (JSON.parse(await get('https://query1.finance.yahoo.com/v1/finance/search?quotesCount=15&newsCount=0&q=' + encodeURIComponent(v))).quotes || []).filter(q => q.symbol && q.quoteType !== 'OPTION');
      if (!still()) return;
      const kinds = { EQUITY: 'Action', ETF: 'ETF', INDEX: 'Indice', CURRENCY: 'Devise', CRYPTOCURRENCY: 'Crypto', FUTURE: 'Contrat à terme', MUTUALFUND: 'Fonds' };
      const list = Core.listings(l), extra = list.filter(q => q.extra).length;
      $('found').innerHTML = list.map(q => { const n = q.longname || q.shortname || q.symbol; return `<button class="row plain" data-act="open" data-s="${esc(q.symbol)}" data-n="${esc(n)}"${q.extra ? ' hidden' : ''}><span><span class="n">${esc(n)}</span><small>${esc([kinds[q.quoteType] || q.typeDisp, q.exchDisp && place(q)].filter(Boolean).join(', '))}</small></span><small>${esc(q.symbol)}</small></button>`; }).join('') + (extra ? `<button class="more" data-act="more-found">Voir plus (autres bourses)</button>` : '') || '<p class="note">Aucun résultat. Essaie le code de la valeur ou son nom complet.</p>';
    } catch { if (still()) $('found').innerHTML = '<p class="note">Recherche impossible. Vérifie ta connexion.</p>'; }
  }, 350);
}
function openSettings() {
  showSheet({ kind: 'settings' }, 'Réglages', `<h3>Indice affiché en grand</h3><select class="field" id="hero" aria-label="Indice affiché en grand">${GROUPS.map(g => `<optgroup label="${g[0]}">${g[1].map(x => `<option value="${esc(x[0])}"${conf.hero === x[0] ? ' selected' : ''}>${esc(x[1])}</option>`).join('')}</optgroup>`).join('')}</select>
    <h3>Fils d'articles</h3>${sources().map(s => `<label class="opt"><span>${esc(s[1])}</span>${conf.feeds.some(f => f.id === s[0]) ? `<button class="link" data-act="del-feed" data-id="${esc(s[0])}">Supprimer</button>` : ''}<input type="checkbox" data-src="${esc(s[0])}"${conf.off.includes(s[0]) ? '' : ' checked'}></label>`).join('')}
    <h3>Ajouter un fil RSS</h3><form class="add" id="feed-form"><input class="field" id="feed-url" inputmode="url" autocomplete="off" placeholder="https://…" aria-label="Adresse du fil RSS"><button class="btn">Ajouter</button></form>
    <h3>Rappels</h3><label class="opt"><span>Me prévenir la veille des résultats<small class="meta">Pour les actions suivies et celles du portefeuille</small></span><input type="checkbox" id="remind"${conf.remind ? ' checked' : ''}></label>
    ${N ? `<h3>Achats automatiques</h3><button class="row plain" data-act="listen"><span><span class="n">Lire les notifications de Trade Republic</span><small>${listening() ? 'Activé' : 'Désactivé'}</small></span></button>` : ''}
    <h3>Widgets</h3><div class="chips wrap">${[['index', 'Indice du jour'], ['list', 'Mes valeurs'], ['wallet', 'Mon portefeuille']].map(w => `<button class="chip" data-act="widget" data-k="${w[0]}">${w[1]}</button>`).join('')}</div>
    <p class="note">Le widget du portefeuille affiche tes montants sur l'écran d'accueil. L'œil de l'onglet Portefeuille les masque aussi là.</p>
    ${tx.length || cashNow() != null ? '<h3>Portefeuille</h3><div class="opt"><span>Effacer toutes les opérations et les espèces</span><button class="link" data-act="wipe-ask">Effacer</button></div>' : ''}
    <h3>Sauvegarde</h3><p class="note">${load('backupTime', 0) ? `Dernière sauvegarde le ${day(load('backupTime', 0), { day: 'numeric', month: 'long' })}.` : 'Aucune sauvegarde pour le moment.'} Le fichier contient ton portefeuille, ton suivi, tes alertes, tes articles et tes réglages. Range-le dans un endroit privé, par exemple ton Drive.</p>
    <div class="two"><button class="btn" data-act="backup">Sauvegarder</button><button class="btn soft" data-act="pick">Restaurer</button></div>
    <h3>Application</h3><div class="opt"><span>Version ${N ? esc(N.version()) : 'd\'essai'}</span><button class="link" data-act="check-update">Chercher une mise à jour</button></div>`);
}

/* ---------- Mises à jour de l'appli ---------- */
let upd = null;
async function checkUpdate(manual) {
  if (!N) return;
  if (!manual && Date.now() - load('updTime', 0) < 36e5 && !load('upd', null)) return;
  try {
    upd = Core.update(JSON.parse(await get('https://api.github.com/repos/neocpt/lacote/releases/latest')), N.version());
    save('updTime', Date.now()); save('upd', upd && upd.v);
    if (manual) toast(upd ? `Version ${upd.v} disponible` : 'Tu as la dernière version');
  } catch { if (manual) toast('Vérification impossible. Réessaie plus tard.'); }
  $('update').hidden = !upd;
  if (upd) $('update').innerHTML = `<span>Version ${upd.v} disponible<small>${esc(upd.notes)}</small></span><button class="btn" data-act="install">Installer</button>`;
  if (manual && upd) goBack();
}
window.onUpdate = m => { const b = document.querySelector('#update .btn'); if (b) { b.disabled = false; b.textContent = 'Installer'; } if (m) toast(m); };

/* ---------- Actions ---------- */
function follow(s, n) {
  const i = watch.findIndex(w => w.s === s);
  if (i >= 0) watch.splice(i, 1); else watch.push({ s, n });
  mine.t = 0; save('watch', watch); share();
  toast(i >= 0 ? `${n} retiré du suivi` : `${n} ajouté au suivi`);
  if (i < 0 && !Q[s]) fetchQuotes([s]).then(() => { share(); if (!sheet) render(); });
}
const ACT = {
  back: goBack, 'check-update': () => checkUpdate(true),
  nothing: () => toast('Aucun cours trouvé pour cette valeur'),
  hide: () => { conf.hide = !conf.hide; save('conf', conf); share(); renderWallet(); },
  who: d => { who = d.k; renderWallet(); },
  'bot-pick': d => { botId = d.s; botError = ''; botAt = 0; renderWallet(); fetchQuotes(botSymbols()).then(showBot); },
  'bot-create': () => { const u = 'https://github.com/settings/personal-access-tokens/new?name=La+Cote&description=Lecture+du+bot&expires_in=366&contents=read'; N ? N.open(u) : window.open(u, '_blank', 'noopener'); },
  'bot-forget': (d, b) => { if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Confirmer : retirer la clé'; return; } N.setBotKey(''); bot = {}; save('bot', bot); botError = ''; renderWallet(); toast('Clé retirée'); },
  'w-pick': d => { if (!d.s) pick.clear(); else if (!pick.delete(d.s)) pick.add(d.s); renderWallet(); },
  'w-mode': d => { conf.wm = d.k; save('conf', conf); renderCurve(); }, 'w-period': d => { conf.wr = d.k; save('conf', conf); renderCurve(); },
  'cash-edit': openCash, 'c-period': d => { conf.cr = d.k; save('conf', conf); renderCash(); },
  backup: saveBackup,
  'restore-ok': () => {
    const d = sheet.b.data;
    ({ watch, alerts, saved, tx, symOf, alias } = d); cash = d.cash || noCash; save('cash', cash); conf = { ...conf, ...d.conf };
    for (const k of ['watch', 'alerts', 'saved', 'tx', 'symOf', 'alias', 'conf', 'txTime']) save(k, k === 'conf' ? conf : d[k]);
    mine.t = 0; news.t = 0; takeTrades(); share(); goBack(); go(tx.length ? 'wallet' : 'watch'); toast('Sauvegarde restaurée'); loadWallet(); refresh();
    if (N && (alerts.length || conf.remind)) N.askNotif();
  },
  import: openImport, 'tr-export': () => N && N.tradeRepublicExport(),
  pick: () => { if (N) return N.pickFile(); const i = document.createElement('input'); i.type = 'file'; i.onchange = () => i.files[0]?.text().then(onFile); i.click(); },
  'import-ok': (d, b) => {
    if (!pending) return;
    b.disabled = true; const file = pending.file, end = Math.max(...file.map(t => Date.parse(t.d)));
    if (pending.flows) takeFlows(pending.flows);
    tx = Core.reconcile(tx, file, keyOf).concat(pending); pending = null;
    todo.filter(x => x.t <= end).forEach(x => dropTrade(x.id)); save('tx', tx); save('txTime', Date.now());
    goBack(); go('wallet'); toast('Import terminé, recherche des cours…'); loadWallet().then(() => { tx = Core.reconcile(tx, file, keyOf); save('tx', tx); takeTrades(); share(); if (!sheet) render(); }); if (N && conf.remind) N.askNotif();
  },
  listen: openListen, allow: () => N && N.allowListening(), 'app-info': () => N && N.appInfo(), complete: d => openComplete(d.id),
  'more-values': () => { sheet.more = true; drawValues(); }, 'more-found': (d, b) => { $('found').querySelectorAll('[hidden]').forEach(r => r.hidden = false); b.remove(); },
  value: async d => { const cur = sheet; cur.v = cur.list.find(v => v.s === d.s); drawValues(); fillCosts(); if (!Q[d.s]) { await fetchQuotes([d.s]).catch(() => {}); if (sheet === cur) fillCosts(); } },
  ignore: d => { dropTrade(d.id); takeTrades(); goBack(); render(); },
  'move-tx': d => openMove(d.id),
  'del-ask': (d, b) => { b.dataset.act = 'del-tx'; b.textContent = 'Confirmer'; },
  'del-tx': d => { tx = tx.filter(t => t.id !== d.id); save('tx', tx); share(); renderPosition(); },
  'wipe-ask': (d, b) => { b.dataset.act = 'wipe'; b.textContent = 'Confirmer : tout effacer'; },
  wipe: () => { load('trn', []).forEach(x => dropTrade(x.id)); save('trnRaw', []); todo = []; tx = []; symOf = {}; alias = {}; cash = noCash; save('cash', cash); save('symOf', symOf); save('alias', alias); save('tx', tx); save('txTime', 0); hist = noHist; save('hist', hist); share(); toast('Portefeuille effacé'); openSettings(); },
  widget: d => N ? N.addWidget(d.k) : toast('Disponible sur le téléphone'),
  'all-banks': (d, b) => { $('v-banks').querySelectorAll('.row[hidden]').forEach(r => r.hidden = false); b.remove(); },
  buy, install: (d, b) => { b.disabled = true; b.textContent = 'Téléchargement…'; N.install(upd.url); }, search: openSearch, settings: openSettings, refresh: () => refresh(true),
  open: d => openSymbol(d.s, d.n, d.r), range: d => loadRange(d.r),
  follow: d => { follow(d.s, d.n); render(); },
  star: () => { follow(sheet.s, sheet.n); $('sheet-actions').innerHTML = starBtn(sheet.s); },
  filter: async d => { filter = d.f; shown = 40; render(); if (filter === 'mine' && watch.length && Date.now() - mine.t > 3e5) refresh(); },
  more: () => { shown += 40; renderNews(); },
  read: (d, el) => {
    if (!read.includes(d.u)) { read.push(d.u); read = read.slice(-500); save('read', read); }
    el.closest('.art').classList.add('read');
    N ? N.open(d.u) : window.open(d.u, '_blank', 'noopener');
  },
  share: d => N ? N.share(arts[d.u].title, d.u) : navigator.clipboard?.writeText(d.u).then(() => toast('Lien copié')),
  keep: (d, el) => {
    const i = saved.findIndex(a => a.url === d.u);
    if (i >= 0) saved.splice(i, 1); else saved.unshift(arts[d.u]);
    save('saved', saved); toast(i >= 0 ? 'Article retiré' : 'Article gardé');
    if (tab === 'saved' && !sheet) return renderSaved();
    el.classList.toggle('on', i < 0); el.setAttribute('aria-pressed', i < 0);
  },
  'del-alert': d => { alerts = alerts.filter(a => a.id !== d.id); save('alerts', alerts); sheet?.kind === 'stock' ? renderAlerts() : render(); },
  'del-feed': d => { conf.feeds = conf.feeds.filter(f => f.id !== d.id); save('conf', conf); openSettings(); }
};
document.addEventListener('pointerdown', e => { if (!e.target.closest('.chart')) document.querySelectorAll('.chart').forEach(c => c.hideTip?.()); });
document.addEventListener('click', e => {
  const t = e.target.closest('[data-tab]'); if (t) return go(t.dataset.tab);
  const b = e.target.closest('[data-act]'); if (b) { if (b.closest('label')) e.preventDefault(); ACT[b.dataset.act](b.dataset, b); }
});
document.addEventListener('input', e => {
  if (/^tn-[qptkfx]$/.test(e.target.id)) { if (/[fx]$/.test(e.target.id)) sheet.ownCosts = true; fillCosts(); }
  if (e.target.id === 'find') find(e.target.value);
  if (e.target.id === 'news-q') { shown = 40; renderNews(); }
  if (e.target.id === 'saved-q') renderSaved();
});
document.addEventListener('change', e => {
  const t = e.target;
  if (t.id === 'sort') { conf.sort = t.value; save('conf', conf); renderWatch(); }
  if (t.id === 'alert-k') $('alert-price').placeholder = t.value === '%' ? 'Pourcentage, par ex. 5' : 'Prix à atteindre';
  if (t.id === 'remind') { conf.remind = t.checked; save('conf', conf); share(); if (t.checked && N) N.askNotif(); }
  if (t.id === 'hero') { setTimeout(share); conf.hero = t.value; save('conf', conf); }
  if (t.dataset.src) { conf.off = t.checked ? conf.off.filter(x => x !== t.dataset.src) : [...conf.off, t.dataset.src]; save('conf', conf); news.t = 0; }
});
document.addEventListener('submit', async e => {
  e.preventDefault();
  if (e.target.id === 'alert-form') {
    const p = Core.number($('alert-price').value.replace('%', '')), q = Q[sheet.s] || sheet.q, pct = $('alert-k').value === '%';
    if (!p) return toast(pct ? 'Écris un pourcentage, par exemple 5' : 'Écris un prix, par exemple 210,50');
    if (q?.p == null) return toast('Attends que le cours soit chargé');
    if (pct && p > 90) return toast('Choisis un pourcentage plus petit');
    if (!pct && p === q.p) return toast('Ce prix est déjà le cours actuel');
    alerts.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), s: sheet.s, n: sheet.n, c: q.type === 'INDEX' ? '' : q.c, p, op: pct ? '%' : p > q.p ? '>' : '<' });
    save('alerts', alerts); $('alert-price').value = ''; $('alert-price').blur(); renderAlerts(); toast('Alerte créée');
    if (N) N.askNotif();
  }
  if (e.target.id === 'cash-form') {
    const x = $('cash-v').value.trim(), v = /^0+([.,]0*)?$/.test(x) ? 0 : Core.number(x.replace('€', ''));
    if (v == null) return toast('Écris ton solde, par exemple 210,50');
    const d = $('cash-d').value || today(); if (d > today()) return toast('Choisis une date passée');
    // Aujourd'hui : maintenant. Un autre jour : le soir, après les achats de la journée
    cash = { ...cash, marks: cash.marks.filter(m => localDay(m[0]) !== d).concat([[d === today() ? Date.now() : +new Date(d + 'T23:59:59'), v]]) }; save('cash', cash); goBack(); toast('Espèces enregistrées'); return;
  }
  if (e.target.id === 'tx-form') {
    const n = Core.number($('tx-q').value), p = Core.number($('tx-p').value), dir = +$('tx-k').value, d = $('tx-d').value, had = wallet().held.find(x => x.key === sheet.s)?.q || 0;
    if (!n || !p || !d) return toast('Remplis le nombre de parts, le prix et la date');
    if (dir < 0 && n > had + 1e-6) return toast('Tu ne peux pas vendre plus que ce que tu as');
    // Une vente est rangée après les achats du même jour, sinon elle serait ignorée
    const at = d === today() ? new Date().toISOString() : d + (dir < 0 ? 'T21:30:00.000Z' : 'T12:00:00.000Z');
    if (dir < 0 && n > (Core.positions(tx.filter(t => t.d <= at), keyOf).find(p => p.key === sheet.s)?.q || 0) + 1e-6) return toast('À cette date, tu avais moins de parts que ça');
    const c = { ...Core.costs('', null, dir, n * p, sheet.s, Q[sheet.s]?.type), fee: Core.number($('tx-f').value) || 0 };
    tx.push({ id: 'me' + Date.now(), d: at, i: '', s: sheet.s, n: sheet.n, a: '', src: 'me', k: 't', q: dir * n, cash: Core.paid(dir, n * p, c), ...c });
    save('tx', tx); sheet.noting = true; renderPosition(); toast(dir > 0 ? 'Achat enregistré' : 'Vente enregistrée'); loadWallet().then(() => { if (sheet?.kind === 'stock') renderPosition(); });
  }
  if (e.target.id === 'tn-find') {
    const v = $('tn-n').value.trim(); if (!v) return;
    await findValues(v);
  }
  if (e.target.id === 'tn-form') {
    const { x, v } = sheet, { n, amount, dir } = tnRead();
    if (!v) return toast('Choisis la valeur concernée');
    if (!n || !amount) return toast('Remplis le nombre de parts et le prix');
    if (dir < 0 && n > (wallet().held.find(h => h.key === v.s)?.q || 0) + 1e-6) return toast('Tu ne peux pas vendre plus que ce que tu as');
    const val = { s: v.s, n: v.name || v.n };
    // Prix très loin du cours : on demande de confirmer
    const cur = sheet;
    if (!Q[v.s]) await fetchQuotes([v.s]);
    if (sheet !== cur) return;
    fillCosts();
    const now = inEuro(v.s), check = v.s + '|' + amount / n, c = tnRead().c;
    if (Core.far(amount / n, now) && sheet.sure !== check) { sheet.sure = check; return toast(`${val.n} cote ${nf(now, 2)} €, pas ${nf(amount / n, 2)} €. Si c'est bien la bonne action, touche encore le bouton.`); }
    if (Core.guess(x.title, x.text) && !x.old) { alias[titleKey(x)] = val; save('alias', alias); }
    if (x.old) {
      const bad = keyOf(x.old);
      for (const k in alias) if (alias[k].s === bad) delete alias[k];
      save('alias', alias);
      Object.assign(tx.find(t => t.id === x.id), { s: val.s, n: val.n, i: '', q: dir * n, cash: Core.paid(dir, amount, c), ...c }); save('tx', tx);
    } else addTrade(x, val, dir, n, amount, c);
    takeTrades(); goBack(); render(); toast('Portefeuille mis à jour'); loadWallet();
  }
  if (e.target.id === 'bot-form') {
    const k = $('bot-key').value.trim();
    // Les anciennes clés (ghp_) ouvrent tous les dépôts : refusées
    if (!/^github_pat_\w{20,}$/.test(k)) return toast('Il faut une clé qui commence par github_pat_');
    if (!N) return toast('Disponible sur le téléphone');
    $('bot-key').value = ''; N.setBotKey(k); botError = ''; botAt = 0; $('bot-form').remove(); renderWallet();
  }
  if (e.target.id === 'feed-form') {
    let u = $('feed-url').value.trim();
    if (!/^https:\/\/\S+\.\S+/.test(u)) return toast("L'adresse doit commencer par https://");
    if (sources().some(s => s[2] === u)) return toast('Ce fil est déjà dans la liste');
    try {
      const xml = await get(u); if (!parseFeed(xml, 'x', '').length) throw 0;
      const n = new DOMParser().parseFromString(xml.trim(), 'text/xml').querySelector('channel > title, feed > title')?.textContent.trim().slice(0, 40) || new URL(u).hostname;
      conf.feeds.push({ id: 'f' + Date.now(), n, u }); save('conf', conf); news.t = 0; toast(n + ' ajouté');
      if (sheet?.kind === 'settings') openSettings();
    } catch { toast("Aucun article trouvé à cette adresse. Il faut l'adresse du fil RSS, pas celle du site."); }
  }
});
document.addEventListener('error', e => { if (e.target.tagName === 'IMG') e.target.replaceWith(document.createElement('span')); }, true);
document.addEventListener('keydown', e => { if (e.key === 'Escape' && sheet) goBack(); });
window.openTab = t => { if (sheet) goBack(); if (TABS[t]) go(t); };
window.onFired = () => { if (sheet?.kind === 'stock') renderAlerts(); else if (!sheet && tab === 'watch') render(); };

/* ---------- Mise à jour automatique ---------- */
const tick = async () => { if (document.hidden) return; await refresh(); if (sheet?.kind === 'stock' && sheet.range === '1d' && $('d-chart').querySelector('.tip')?.hidden !== false) loadRange('1d', true); else if (sheet?.range === 'buy' && !$('d-chart').querySelector('.tip:not([hidden])')) showSince(true); };
setInterval(tick, 6e4);
document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - quoteTime > 3e4) tick(); if (!document.hidden) { checkUpdate(); takeTrades(); if (sheet?.kind === 'listen') openListen(); else if (!sheet && tab === 'wallet') render(); } });
addEventListener('resize', () => { if (sheet?.q && $('d-chart')) drawChart(sheet.q, sheet.range); else if (!sheet && tab === 'wallet') render(); });
go('markets'); refresh(); checkUpdate();
if (N) N.ready();
