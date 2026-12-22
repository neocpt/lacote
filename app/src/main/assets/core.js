// Fonctions pures (sans réseau ni écran), testées par tests/core.test.js
const Core = {
  // Réponse Yahoo "spark" ou "chart" -> cours simplifié
  quote(symbol, r) {
    const m = r.meta || {}, raw = r.indicators?.quote?.[0]?.close || [], ts = r.timestamp || [];
    const pts = [];
    ts.forEach((t, i) => { if (raw[i] != null) pts.push([t, raw[i]]); });
    const reg = m.currentTradingPeriod?.regular;
    return {
      s: symbol, n: (m.longName || m.shortName || symbol).replace(/\s{2,}.*$/, ''), p: m.regularMarketPrice ?? null,
      prev: m.chartPreviousClose ?? m.previousClose ?? null, lo: m.regularMarketDayLow, hi: m.regularMarketDayHigh,
      lo52: m.fiftyTwoWeekLow, hi52: m.fiftyTwoWeekHigh, vol: m.regularMarketVolume, c: m.currency || '',
      ex: m.fullExchangeName || '', type: m.instrumentType || '', t: m.regularMarketTime || 0,
      start: reg?.start || 0, end: reg?.end || 0, pts
    };
  },
  pct(p, prev) { return p == null || !prev ? null : (p - prev) / prev * 100; },
  isOpen(q, now) { return !!q && now >= q.start && now < q.end; },
  // Mot à chercher dans les titres : "Airbus SE" -> "Airbus", "LVMH Moët Hennessy - ..." -> "LVMH"
  keyword(name) {
    let n = name.split(/ - |,|\(/)[0].trim().replace(/^The /, '');
    const first = n.split(' ')[0];
    if (/^[A-Z0-9]{4,}$/.test(first) && n !== n.toUpperCase()) return first;
    const tail = /[\s.]+(SE|S\.?A\.?|N\.?V\.?|PLC|AG|Inc|Corp|Corporation|Company|Co|Ltd|Limited|Group|Holdings?|Platforms|S\.?p\.?A|Société anonyme|Société européenne|SCA|ETF)\.?$/i;
    let before;
    do { before = n; n = n.replace(tail, '').trim(); } while (n !== before && n);
    n = n || name;
    return n === n.toUpperCase() && n.length > 4 ? n.toLowerCase().replace(/(^|[\s'-])\p{L}/gu, x => x.toUpperCase()) : n;
  },
  fold(s) { return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/’/g, "'").toLowerCase(); },
  mentions(title, kw) {
    const k = Core.fold(kw).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return k.length > 1 && new RegExp('(^|[^a-z0-9])' + k + '($|[^a-z0-9])').test(Core.fold(title));
  },
  // Investing écrit "2026-12-22 16:51:11" sans fuseau : c'est de l'UTC
  date(s) {
    if (!s) return 0;
    s = s.trim();
    const t = Date.parse(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(s) ? s.replace(' ', 'T') + 'Z' : s);
    return isNaN(t) ? 0 : t;
  },
  // "1 234,56" -> 1234.56
  number(s) { const x = parseFloat(String(s).replace(/[\s\u00a0\u202f]/g, '').replace(',', '.')); return isFinite(x) && x > 0 ? x : null; },
  // Note d'une banque -> acheter / garder / vendre
  grade(g) {
    g = String(g || '').toLowerCase();
    if (/sell|under|reduce|negative/.test(g)) return 'Vendre';
    if (/buy|outperform|overweight|positive|accumulate|add/.test(g)) return 'Acheter';
    if (/hold|neutral|equal|in-line|perform|mixed/.test(g)) return 'Garder';
    return g ? g[0].toUpperCase() + g.slice(1) : '';
  },
  // Mouvement déclaré par un grand investisseur : "Add 7.15%" -> "+7,15 % d'actions"
  move(t) {
    const m = String(t || '').trim().match(/^(Add|Reduce|Buy|Sell)\s*([\d.]+)?/i);
    if (!m) return { dir: 0, text: 'Position inchangée' };
    const k = m[1].toLowerCase(), n = (m[2] || '').replace('.', ',');
    return k === 'buy' ? { dir: 1, text: 'Vient d\'acheter' } : k === 'add' ? { dir: 1, text: `A acheté ${n} % de plus` } : k === 'sell' ? { dir: -1, text: 'A vendu' } : { dir: -1, text: `A réduit de ${n} %` };
  },
  // Version publiée sur GitHub -> { v, url, notes } si elle est plus récente
  update(rel, current) {
    const v = parseInt(String(rel.tag_name || '').replace(/^v/, ''), 10), f = (rel.assets || []).find(a => a.name === 'lacote.apk');
    return f && v > parseInt(current, 10) ? { v, url: f.browser_download_url, notes: String(rel.body || '').trim().slice(0, 200) } : null;
  },
  // Fusionne, enlève les doublons (même titre), trie du plus récent au plus ancien
  merge(lists, max) {
    const seen = new Set(), out = [];
    for (const a of lists.flat().sort((x, y) => y.t - x.t)) {
      const k = Core.fold(a.title).replace(/[^a-z0-9]/g, '').slice(0, 80);
      if (seen.has(k)) continue;
      seen.add(k); out.push(a);
      if (out.length >= max) break;
    }
    return out;
  }
};
if (typeof module !== 'undefined') module.exports = Core;
