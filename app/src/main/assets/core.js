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
  // Ouvert = le prix affiché peut encore bouger : 20 min de plus après la séance (enchère de clôture, retard de Yahoo).
  // Aucun échange 45 min après l'ouverture prévue : jour férié. Les cryptos ne ferment jamais. Même règle dans Widgets.kt
  isOpen(q, now) { return !!q && (q.type === 'CRYPTOCURRENCY' || now >= q.start && now < q.end + 1200 && (q.t >= q.start || now < q.start + 2700)); },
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
  // Fichier CSV -> lignes { colonne: valeur }
  csv(text) {
    text = text.replace(/^\uFEFF/, '');
    const first = text.slice(0, text.search(/\r|\n|$/)), sep = first.split(';').length > first.split(',').length ? ';' : ',';
    const rows = []; let row = [], cell = '', quoted = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quoted) { if (c !== '"') cell += c; else if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
      else if (c === '"') quoted = true;
      else if (c === sep) { row.push(cell); cell = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
      else cell += c;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    const head = (rows.shift() || []).map(h => h.trim().toLowerCase());
    return rows.filter(r => r.some(x => x)).map(r => Object.fromEntries(head.map((h, i) => [h, (r[i] || '').trim()])));
  },
  // Export officiel de Trade Republic -> opérations. Seules les colonnes utiles sont gardées (jamais l'IBAN ni les paiements).
  // k : t = achat ou vente, c = opération sur titres (split, transfert), v = dividende. cash : argent reçu (+) ou payé (-), en euros.
  tradeRepublic(text) {
    const rows = Core.csv(text);
    if (!rows.length || !['category', 'type', 'symbol', 'shares', 'amount'].every(k => k in rows[0])) return null;
    const num = x => { const v = parseFloat(x); return isFinite(v) ? v : 0; }, out = [];
    for (const r of rows) {
      if (!/^[A-Z]{2}[A-Z0-9]{9}\d$/.test(r.symbol)) continue;
      const cat = r.category.toUpperCase(), type = r.type.toUpperCase(), n = num(r.shares), money = num(r.amount) + num(r.fee) + num(r.tax);
      const o = { id: r.transaction_id || [r.datetime || r.date, r.symbol, type, r.shares, r.amount].join('|'), d: r.datetime || r.date, i: r.symbol, n: r.name || r.symbol, a: r.asset_class || '', src: 'tr', fee: Math.abs(num(r.fee)), tax: Math.abs(num(r.tax)) };
      if (/DIVIDEND|DISTRIBUTION/.test(type) && num(r.amount)) out.push({ ...o, k: 'v', q: 0, cash: money });
      else if (cat === 'TRADING' && n) {
        const q = type === 'SELL' ? -Math.abs(n) : type === 'BUY' ? Math.abs(n) : n;
        out.push({ ...o, k: 't', q, cash: num(r.amount) ? money : -q * num(r.price) + num(r.fee) + num(r.tax) });
      } else if (/^(DELIVERY|CORPORATE_ACTION)$/.test(cat) && n && !/TAX/.test(type)) out.push({ ...o, k: 'c', q: n, cash: 0 });
    }
    return out;
  },
  // Même fichier -> argent entré et sorti du compte : { from, to, flows: [[moment, montant]] }. Ni noms, ni marchands, ni IBAN.
  cashFlows(text) {
    const rows = Core.csv(text), num = x => { const v = parseFloat(x); return isFinite(v) ? v : 0; }, m = new Map(), days = [];
    if (!rows.length || !['category', 'type', 'amount'].every(k => k in rows[0])) return null;
    for (const r of rows) {
      const t = Date.parse(r.datetime || r.date); if (isNaN(t)) continue;
      days.push(t);
      const trade = r.category.toUpperCase() === 'TRADING' && !num(r.amount), n = Math.abs(num(r.shares)) * (r.type.toUpperCase() === 'SELL' ? 1 : -1);
      const v = (trade ? n * num(r.price) : num(r.amount)) + num(r.fee) + num(r.tax);
      if (v) m.set(t, (m.get(t) || 0) + v);
    }
    return days.length ? { from: Math.min(...days), to: Math.max(...days), flows: [...m].sort((a, b) => a[0] - b[0]) } : null;
  },
  // Un nouvel import remplace la période qu'il couvre
  addFlows(cash, c) { return { ...cash, to: Math.max(cash.to || 0, c.to), flows: cash.flows.filter(f => f[0] < c.from || f[0] > c.to).concat(c.flows).sort((a, b) => a[0] - b[0]) }; },
  // Espèces : { start, at(moment) }, ou null si on n'en sait rien. marks : soldes écrits à la main [[moment, solde]], ils font foi.
  // Après la fin du fichier importé, les achats et ventes connus de l'appli prennent le relais.
  balance(cash, tx) {
    const marks = [...cash.marks].sort((a, b) => a[0] - b[0]), first = marks[0];
    if (!first && !cash.flows.length) return null;
    const moves = cash.flows.concat(tx.filter(t => t.k === 't' && t.src !== 'tr' && !t.free).map(t => [Date.parse(t.d), t.cash]).filter(m => m[0] > (cash.to || 0)));
    const sum = (a, b) => moves.reduce((x, m) => m[0] > a && m[0] <= b ? x + m[1] : x, 0);
    return {
      start: Math.min(cash.flows[0]?.[0] ?? Infinity, first?.[0] ?? Infinity),
      at(ms) { const m = marks.findLast(m => m[0] <= ms); return Math.round((m ? m[1] + sum(m[0], ms) : first ? first[1] - sum(ms, first[0]) : sum(-Infinity, ms)) * 100) / 100; }
    };
  },
  // Nombre écrit à la française ou à l'anglaise ; sure = false si "1,234" peut vouloir dire deux choses
  amount(s) {
    let x = s.replace(/[\s\u00a0\u202f']/g, '');
    const sure = !/^[1-9]\d{0,2}[.,]\d{3}$/.test(x), c = x.lastIndexOf(','), p = x.lastIndexOf('.');
    if (c >= 0 && p >= 0) x = c > p ? x.replace(/\./g, '').replace(',', '.') : x.replace(/,/g, '');
    else if ((x.match(/[.,]/g) || []).length > 1) x = x.replace(/[.,]/g, '');
    else x = x.replace(',', '.');
    return { v: parseFloat(x), sure };
  },
  // Notification Trade Republic -> ce qu'on y comprend, ou null si ce n'est pas un ordre exécuté
  tradeNotif(title, text) {
    const all = (title + ' \n ' + text).replace(/[\u00a0\u202f]/g, ' '), f = Core.fold(all);
    if (/annul|cancel|refus|reject|expir|echou|fail|storn|abgelehnt|\bpas\b|\bnot\b|\bnicht\b|\bsera\b|seront|will be|\bwird\b|bientot|upcoming|demain|tomorrow|morgen/.test(f)) return null;
    const sell = /\bvente|vendu|\bsell|\bsold|\bsale\b|verkauf/.test(f), free = !sell && /\bbonus|\bprime\b|cadeau|offert|recompense|gratuit|reward|\bgift|\bfree\b|geschenk|pramie/.test(f), buy = free || /achat|achet|\bbuy|bought|purchase|(^|[^r])kauf|gekauft|plan d|savings plan|sparplan|saveback|round.?up|arrondi/.test(f);
    const done = /execut|ausgef|achete|vendu|bought|\bsold|gekauft|verkauft|filled|effectue|realise/.test(f) || free && /recu|recois|ajoute|attribue|credite|debloque|obtenu|gagne|received|added|granted|unlocked|erhalten/.test(f), dir = sell === buy ? 0 : buy ? 1 : -1;
    const NUM = '(\\d{1,3}(?: \\d{3})+(?:[.,]\\d+)?|\\d+(?:[.,]\\d+)*)', at = (...l) => { for (const r of l) { const m = f.match(new RegExp(r)); if (m) return Core.amount(m[1]); } return null; };
    const E = NUM + ' ?(?:€|eur\\b)', E2 = '(?:€|eur) ?' + NUM, any = p => [p + E, p + E2];
    const q = at(NUM + ' ?(?:x\\b|×|parts?\\b|actions?\\b|titres?\\b|shares?\\b|stuck\\b|aktien?\\b|anteile?\\b|units?\\b|unites?\\b)', '\\bx ?' + NUM);
    const price = at(...any('(?:\\ba|au (?:prix|cours) (?:moyen )?de|\\bat|\\bzu|zum (?:preis|kurs) von|@|\\bprix[^\\d€]{0,20}|\\bprice[^\\d€]{0,20}|\\bkurs[^\\d€]{0,20}) ?'), ...any('').map(r => r + ' ?(?:par|per|pro|/) ?(?:part|action|titre|share|stuck|aktie|unit)'));
    const total = at(...any('(?:\\bpour|\\bfor|\\bfur|montant[^\\d€]{0,15}|\\btotal\\b[^\\d€]{0,15}|amount[^\\d€]{0,15}) ?')) || (price ? null : at(...any('')));
    if (!done && (free || !(dir && q))) return null;
    const isin = (all.match(/\b[A-Z]{2}[A-Z0-9]{9}\d\b/) || [''])[0], ok = x => !x || x.sure && x.v > 0;
    const agree = !(q && price && total) || Math.abs(q.v * price.v / total.v - 1) < .05;
    return { dir, q: q?.v || 0, price: price?.v || 0, total: total?.v || 0, isin, free, done, clear: !!(done && dir && (q || total) && ok(q) && ok(price) && ok(total) && agree), sure: !!(done && dir && q && (price || total) && ok(q) && ok(price) && ok(total) && agree) };
  },
  // Cette notification annonce-t-elle une opération déjà présente dans le fichier importé ?
  imported(time, r, tx) {
    return tx.some(t => t.src === 'tr' && t.k === 't' && (!r.dir || r.dir * t.q > 0) && time - Date.parse(t.d) > -12e4 && time - Date.parse(t.d) < 9e5
      && (r.q ? Math.abs(r.q / Math.abs(t.q) - 1) < .01 : r.total > 0 && Math.abs(r.total - Math.abs(t.cash)) < 1.5));
  },
  // Nombre de parts d'une notification, calculé avec le cours du moment si elle ne le dit pas. null : trop incertain
  fill(r, now, held) {
    const unit = r.price || (r.q && r.total ? r.total / r.q : 0);
    if (!r.clear || !(now > 0) || unit && Math.abs(unit / now - 1) > .1 || r.dir < 0 && !(held > 0)) return null;
    let q = r.q || r.total / (unit || now); const est = !r.q && !r.price;
    if (r.dir < 0) { if (est && Math.abs(q / held - 1) < .1) q = held; if (q > held + 1e-6) return null; }
    return { q: +q.toFixed(6), amount: r.total || q * (unit || now), est };
  },
  // Ce qui reste d'une notification sans les chiffres ni les mots courants : sans doute le nom de la valeur, sinon ''
  guess(title, text) {
    const common = /^(l|d|a|au|aux|de|des|du|la|le|les|un|une|et|en|dans|sur|par|pour|ton|ta|tes|votre|vos|ete|est|sont|avec|tu|as|vous|avez|achat|achats|achete|achetes|vente|ventes|vendu|vendus|ordre|ordres|execute|executes|executee|executees|execution|action|actions|part|parts|titre|titres|prix|cours|moyen|montant|total|investi|investis|plan|epargne|programme|limite|marche|stop|reussi|reussie|trade|republic|eur|euro|euros|x|the|your|you|of|at|for|to|has|have|been|was|is|and|in|order|orders|executed|buy|bought|sell|sold|sale|purchase|share|shares|price|amount|invested|savings|saveback|round|up|limit|market|filled|bonus|prime|cadeau|offert|offerte|offertes|offerts|recompense|gratuit|gratuite|reward|gift|free|recu|recue|recois|ajoute|ajoutee|attribue|attribuee|credite|debloque|debloquee|obtenu|gagne|received|added|felicitations|bravo|compte|portefeuille|effectue|realise|der|die|das|dein|deine|zu|zum|fur|von|wurde|wurden|kauf|gekauft|verkauf|verkauft|ausgefuhrt|stuck|aktie|aktien|anteile|preis|kurs|sparplan|order)$/;
    const seen = new Set();
    return (title + ' ' + text).replace(/[€$£×@:;!?()"«»•·|/]|[.,](?=\s|$)/g, ' ').replace(/(^|\s)[dl]['’]/gi, '$1').split(/\s+/)
      .filter(w => { const f = Core.fold(w); return /\p{L}/u.test(w) && !common.test(f) && !seen.has(f) && seen.add(f); }).slice(0, 5).join(' ');
  },
  // Résultats de recherche Yahoo : une ligne par entreprise, Paris en priorité ; ses autres cotations ont extra = true
  listings(quotes) {
    const m = new Map(), rank = q => q.symbol.endsWith('.PA') ? 0 : /OTC/i.test(q.exchDisp || '') ? 2 : 1;
    for (const q of quotes) {
      // Les fonds aux noms proches sont différents : nom complet exigé
      const n = q.longname || q.shortname || q.symbol, k = q.quoteType + '|' + Core.fold(q.quoteType === 'EQUITY' ? Core.keyword(n) : n).replace(/^l'/, '').replace(/[^a-z0-9]+/g, ' ').trim();
      m.has(k) ? m.get(k).push(q) : m.set(k, [q]);
    }
    const all = [...m.values()].map(l => l.sort((a, b) => rank(a) - rank(b)));
    return [...all.map(l => ({ ...l[0], extra: false })), ...all.flatMap(l => l.slice(1).map(q => ({ ...q, extra: true })))];
  },
  // Compte virtuel du bot ; euro(s) : cours actuel en euros, 0 si inconnu. Sans tous les cours, on garde la valeur de la dernière séance.
  bot(p, orders, euro) {
    const last = p.history.at(-1), held = Object.entries(p.positions).filter(x => x[1].qty > 0).map(([s, x]) => {
      const now = euro(s), cost = x.qty * x.avg_price, value = now ? now * x.qty : null;
      return { s, q: x.qty, value, total: value == null ? null : value - cost, paid: cost };
    }).sort((a, b) => (b.value ?? -1) - (a.value ?? -1));
    const live = held.every(h => h.value != null), value = live ? p.cash + held.reduce((x, h) => x + h.value, 0) : last?.equity ?? p.initial_cash;
    return { held, live, cash: p.cash, start: p.initial_cash, value, gain: value - p.initial_cash, day: last?.date || '', curve: p.history.map(h => [h.date + 'T23:59', h.equity, p.initial_cash]),
      wait: orders.filter(o => o.status === 'pending'), done: orders.filter(o => o.status === 'filled').sort((a, b) => a.fill_date < b.fill_date ? 1 : a.fill_date > b.fill_date ? -1 : 0) };
  },
  // Garde seulement ce qui s'affiche ; null si le fichier n'a pas la forme attendue
  botData(p, orders) {
    const n = v => typeof v === 'number' && isFinite(v), s = v => typeof v === 'string';
    if (!p || !n(p.cash) || !n(p.initial_cash) || typeof p.positions !== 'object' || !p.positions || !Array.isArray(p.history) || !Array.isArray(orders)) return null;
    return {
      p: { cash: p.cash, initial_cash: p.initial_cash, positions: Object.fromEntries(Object.entries(p.positions).filter(x => n(x[1]?.qty) && n(x[1]?.avg_price)).map(([k, x]) => [k, { qty: x.qty, avg_price: x.avg_price }])), history: p.history.filter(h => /^\d{4}-\d\d-\d\d$/.test(h?.date) && n(h.equity)).map(h => ({ date: h.date, equity: h.equity })) },
      o: orders.filter(o => s(o?.ticker) && n(o.qty) && (o.status === 'pending' || o.status === 'filled' && n(o.fill_price) && s(o.fill_date))).map(({ ticker, side, qty, status, signal_date, ref_price, fill_date, fill_price }) => ({ ticker, side, qty, status, signal_date, ref_price, fill_date, fill_price })).slice(-80)
    };
  },
  // Prix par part trop loin du cours : sans doute une autre valeur
  far(paid, now) { return !!(paid > 0 && now > 0) && Math.abs(paid / now - 1) >= .3; },
  // Valeurs connues citées dans un texte ; un nom contenu dans un autre nom cité ne compte pas
  named(text, list) {
    const t = ' ' + Core.fold(text).replace(/[^a-z0-9&]+/g, ' ') + ' ', hit = new Map();
    const flat = s => Core.fold(s).replace(/[^a-z0-9&]+/g, ' ').trim();
    for (const w of list) {
      // Nom complet d'abord ; le mot-clé seul ("LVMH") ne suffit pas pour les fonds ("MSCI")
      const k = [flat(w.n.replace(/\(.*/, '')), flat(Core.keyword(w.n))].find((k, i) => k.length > 2 && !(i && /^(msci|ishares|amundi|vanguard|xtrackers|spdr|invesco|s&p|stoxx|ftse|core)$/.test(k)) && t.includes(' ' + k + ' '));
      if (k) hit.set(w.s, { ...w, k });
    }
    const l = [...hit.values()];
    return l.filter(a => !l.some(b => b.k !== a.k && (' ' + b.k + ' ').includes(' ' + a.k + ' ')));
  },
  // Après un import : le fichier fait foi, on retire ce qui avait été lu dans les notifications ou noté à la main
  reconcile(tx, file, keyOf) {
    const real = file.filter(t => t.k === 't'), ms = t => Date.parse(t.d);
    if (!real.length) return tx;
    const min = Math.min(...file.map(ms)), max = Math.max(...file.map(ms)), used = new Set();
    return tx.filter(t => {
      if (t.src === 'me' && t.k === 't') {
        // Notée à la main : retirée seulement si le fichier contient la même opération
        const m = real.find(r => !used.has(r) && keyOf(r) === keyOf(t) && Math.abs(r.q / t.q - 1) < 1e-3 && Math.abs(r.cash / t.cash - 1) < .05 && Math.abs(ms(r) - ms(t)) < 4 * 864e5);
        if (m) used.add(m);
        return !m;
      }
      if (t.src !== 'tn') return true;
      if (ms(t) >= min && ms(t) <= max) return false;
      const m = real.find(r => !used.has(r) && r.q * t.q > 0 && Math.abs(ms(r) - ms(t)) < 4 * 864e5 && (keyOf(r) === keyOf(t) ? Math.abs(r.q / t.q - 1) < .02
        // Même quantité, même montant, même jour : la même opération, rangée dans une autre valeur
        : Math.abs(r.q / t.q - 1) < 1e-4 && Math.abs(r.cash / t.cash - 1) < .02 && Math.abs(ms(r) - ms(t)) < 864e5));
      if (m) used.add(m);
      return !m;
    });
  },
  // Frais de Trade Republic (1 € par ordre, 0 pour un plan d'épargne) et taxe sur les achats de grandes actions françaises (0,4 %, estimée).
  // r : lecture de la notification. Si son total dépasse déjà parts x prix, tout est compris dedans.
  costs(text, r, dir, amount, s, type) {
    if (dir > 0 && r?.q && r.price && r.total - r.q * r.price > .5) return { fee: 0, tax: 0 };
    const plan = /plan d|savings plan|sparplan|saveback|round.?up|arrondi/.test(Core.fold(text || ''));
    // Cotées à Paris mais étrangères : pas de taxe
    const fr = /\.PA$/.test(s || '') && type === 'EQUITY' && !/^(AIR|STMPA|STLAP|APAM|MT)\./.test(s);
    return { fee: plan ? 0 : 1, tax: dir > 0 && fr ? Math.round(amount * .4) / 100 : 0 };
  },
  // Argent sorti (achat, négatif) ou reçu (vente), frais et taxe compris
  paid(dir, amount, c) { return -dir * amount - c.fee - c.tax; },
  // Achats lus dans une notification avant la version 18 : enregistrés sans les frais. typeOf(s) vide : cours pas encore connu, on attend.
  addCosts(tx, typeOf) {
    const done = [];
    for (const t of tx) {
      if (t.src !== 'tn' || t.k !== 't' || t.fee != null || t.d < '2026-12-22' || !typeOf(t.s)) continue;
      const dir = Math.sign(t.q), amount = Math.abs(t.cash), r = t.m ? Core.tradeNotif(...t.m) : null, read = r?.q && r.price ? r.q * r.price : 0;
      // Montant déjà corrigé à la main : on n'y touche pas
      const c = read && Math.abs(amount / read - 1) > .005 ? { fee: 0, tax: 0 } : Core.costs(t.m?.join(' '), r, dir, amount, t.s, typeOf(t.s));
      Object.assign(t, c, { cash: Core.paid(dir, amount, c) });
      if (c.fee || c.tax) done.push(t);
    }
    return done;
  },
  // Achats au seul prix des actions, sans frais ni taxe (taxOnly : seule la taxe est enlevée). "tx" garde l'argent vraiment débité
  noFees(tx, taxOnly) { return tx.map(t => { const x = t.k === 't' ? (t.tax || 0) + (taxOnly ? 0 : t.fee || 0) : 0; return x ? { ...t, cash: t.cash + x } : t; }); },
  // Achats enregistrés sans leurs frais à part, alors que le montant les comprend : notés à la main, importés, ou d'avant la lecture des notifications.
  // once : une seule fois, aussi ceux en parts entières marqués « 0 € de frais » avant la version 20
  addFees(tx, once) {
    const whole = t => Math.abs(t.q - Math.round(t.q)) < 1e-6;
    const l = tx.filter(t => t.k === 't' && t.q > 0 && -t.cash > 1 && (t.fee == null ? t.src === 'me' || t.src === 'tr' && whole(t) || t.src === 'tn' && t.d < '2026-12-22' : once && !t.fee && whole(t) && t.d < '2026-12-30'));
    l.forEach(t => { t.fee = 1; t.tax ||= 0; }); return l.length;
  },
  // Réponse de LS Exchange, la bourse de Trade Republic -> cours en euros. prev : clôture de la veille, à 23 h.
  // Ses heures sont celles de Berlin, écrites comme si c'était de l'UTC. Même lecture dans Data.kt
  exchange(r) {
    const raw = (r?.series?.intraday?.data || []).filter(x => x[1] > 0), prev = r?.info?.plotlines?.find(l => l.id === 'previousDay')?.value;
    if (!raw.length) return null;
    const last = raw.at(-1)[0], wall = ms => Date.parse(new Date(ms).toLocaleString('sv', { timeZone: 'Europe/Berlin' }).replace(' ', 'T') + 'Z');
    const off = Math.round((wall(last - 36e5) - (last - 36e5)) / 1e3), day = Math.floor(last / 864e5) * 86400 - off, m = new Map();
    for (const [t, p] of raw) m.set(Math.floor(t / 9e5), [t / 1e3 - off, p]);
    // Ouverte de 7 h 30 à 23 h ; isOpen ajoute 20 min à "end"
    return { p: raw.at(-1)[1], prev: prev > 0 ? prev : null, t: last / 1e3 - off, day, start: day + 27000, end: day + 81600, pts: [...m.values()] };
  },
  // Cours habituel remplacé par celui de LS Exchange, remis dans la même devise (rate : taux de change). Trop vieux ou trop loin : on garde l'habituel
  onExchange(q, l, rate) {
    if (!q || !l?.p || !rate || q.type === 'CRYPTOCURRENCY' || l.t < q.t - 3600) return q;
    const k = rate * Core.fx(q.c).k;
    return Core.far(l.p * k, q.p) ? q : { ...q, p: l.p * k, prev: (l.prev ?? l.p) * k, t: l.t, start: l.start, end: l.end, ls: l };
  },
  // Historique d'une valeur, en euros, avec la dernière journée prise chez LS Exchange. fx : historique du taux de change
  withExchange(h, fx, l, now) {
    const k = Core.fx(h.c).k, eve = Core.stamp((l.day - 60) * 1e3); let i = 0;
    const old = h.pts.map(([d, x]) => { while (fx && i + 1 < fx.length && fx[i + 1][0] <= d) i++; return [d, x / (fx ? fx[i][1] : 1) / k]; }).filter(p => p[0] < eve);
    return { ...h, c: 'EUR', pts: old.concat(l.prev ? [[eve, l.prev]] : [], l.pts.map(([t, p]) => [Core.stamp(t * 1e3), p]).filter(p => p[0] < now), [[now, l.p]]) };
  },
  // Opérations -> positions, au prix de revient moyen
  positions(list, keyOf) {
    const m = {}, carry = {};
    const order = [...list].sort((a, b) => a.d < b.d ? -1 : a.d > b.d ? 1 : a.q - b.q);
    for (const t of order) {
      const key = keyOf(t), p = m[key] ||= { key, n: t.n, i: t.i || '', a: t.a || '', q: 0, cost: 0, paid: 0, real: 0, div: 0, src: new Set() }, day = t.d.slice(0, 10);
      p.n = t.n; p.src.add(t.src);
      if (t.k === 'v') { p.div += t.cash; continue; }
      if (t.q > 0) {
        p.q += t.q;
        // Un titre remplacé par un autre (split, fusion) garde son prix d'achat
        const add = t.k === 't' ? -t.cash : carry[day] || 0;
        p.cost += add; p.paid += add; if (t.k !== 't') carry[day] = 0;
      } else if (p.q > 0) {
        const out = p.cost * Math.min(1, -t.q / p.q);
        p.q += t.q; p.cost -= out;
        if (t.k === 't') p.real += t.cash - out; else carry[day] = (carry[day] || 0) + out;
      }
      if (p.q < 1e-6) { p.q = 0; p.cost = 0; }
    }
    return Object.values(m);
  },
  // Parts achetées depuis la dernière séance ("day") : elles comptent à leur prix d'achat, pas à la clôture de la veille
  before(q, prev, buys, day) {
    const l = buys.filter(b => b[0] >= day), n = l.reduce((x, b) => x + b[1], 0), paid = l.reduce((x, b) => x + b[2], 0), k = n > q ? q / n : 1;
    return (q - n * k) * prev + paid * k;
  },
  // Historique Yahoo -> { c, pts: [[jour, cours]], splits: [[jour, rapport]] }. +2 h : le change est daté de 23 h la veille en été.
  history(r) {
    const off = (r.meta?.gmtoffset || 0) + 7200, day = t => new Date((t + off) * 1e3).toISOString().slice(0, 10), raw = r.indicators?.quote?.[0]?.close || [], m = new Map();
    (r.timestamp || []).forEach((t, i) => { if (raw[i] != null) m.set(day(t), raw[i]); });
    return { c: r.meta?.currency || '', pts: [...m], splits: Object.values(r.events?.splits || {}).map(s => [day(s.date), s.numerator / s.denominator]) };
  },
  // Moments écrits "2026-12-22T14:45" (UTC). Un cours de clôture est noté à 23:59.
  stamp(ms) { return new Date(ms).toISOString().slice(0, 16); },
  // Cours toutes les 15 min -> [[moment, cours]], datés de la fin de chaque quart d'heure
  fine(r, now) {
    const raw = r.indicators?.quote?.[0]?.close || [], m = new Map();
    (r.timestamp || []).forEach((t, i) => { if (raw[i] != null) m.set(Core.stamp(Math.min(t * 1e3 + 9e5, now)), raw[i]); });
    return [...m];
  },
  // Un cours par jour, puis tous les quarts d'heure à partir du jour "from", puis le cours du moment
  blend(days, fine, from, now, live) {
    const old = days.filter(p => !fine?.length || p[0] < from).map(p => [p[0] + 'T23:59', p[1]]).filter(p => p[0] < now), l = old.concat((fine || []).filter(p => p[0] >= from && p[0] < now));
    const last = live ?? l.at(-1)?.[1]; return last == null ? [] : l.concat([[now, last]]);
  },
  // Portefeuille au fil du temps. H : historiques par symbole (voir blend), etf : symbole de comparaison. Avant "from", les opérations sont comptées en fin de journée.
  // v = valeur, cost = prix d'achat de ce qui est détenu, flow = argent mis (+) ou repris (-) ce jour-là, gain = gain total, dividendes et ventes compris
  curve(tx, keyOf, H, etf, from = '9', now = '9') {
    const dayOf = t => { const s = Core.stamp(Date.parse(t.d)), x = s < from ? s.slice(0, 10) + 'T23:59' : s; return x < now ? x : now; }, ops = tx.filter(t => { const h = H[keyOf(t)], f = h && Core.fx(h.c).fx; return h?.pts.length && (!f || H[f]?.pts.length); }), keys = [...new Set(ops.map(keyOf))];
    if (!ops.length || !H[etf]?.pts.length) return [];
    const first = ops.map(dayOf).sort()[0], byDay = {}, walk = {};
    for (const t of ops) (byDay[dayOf(t)] ||= []).push(t);
    const days = [...new Set([...Object.keys(byDay), ...[...keys, etf].flatMap(k => H[k].pts.map(p => p[0]))])].filter(d => d >= first).sort();
    // Dernier cours connu ce jour-là (les jours sont lus dans l'ordre)
    const at = (s, d) => { const p = H[s].pts; let i = walk[s] || 0; while (i + 1 < p.length && p[i + 1][0] <= d) i++; walk[s] = i; return p[i][1]; };
    const eur = (s, d) => { const f = Core.fx(H[s].c); return at(s, d) / (f.fx ? at(f.fx, d) : 1) / f.k; };
    const held = {}, ratios = [], gifts = {};
    for (const d in byDay) held[d] = Core.positions(ops.filter(t => dayOf(t) <= d), keyOf).filter(p => p.q > 0);
    // Les cours passés de Yahoo tiennent déjà compte des splits : les anciennes quantités doivent suivre. Le reste est un transfert de titres.
    for (const d in byDay) for (const k of new Set(byDay[d].filter(t => t.k === 'c').map(keyOf))) {
      const dq = byDay[d].filter(t => t.k === 'c' && keyOf(t) === k).reduce((x, t) => x + t.q, 0), now = held[d].find(p => p.key === k)?.q || 0, r = now / (now - dq);
      if (H[k].splits.some(s => Math.abs(Date.parse(s[0]) - Date.parse(d)) < 10 * 864e5 && Math.abs(r / s[1] - 1) < .05)) ratios.push([k, d, r]);
      else if (Math.abs(dq) > 1e-6) (gifts[d] ||= []).push([k, dq]);
    }
    const later = (k, d) => ratios.reduce((x, r) => r[0] === k && r[1] > d ? x * r[2] : x, 1);
    const quoted = Object.fromEntries([...keys, etf].map(k => [k, new Set(H[k].pts.map(p => p[0]))]));
    let pos = [], net = 0, div = 0;
    return days.flatMap((d, i) => {
      // own : une valeur détenue est cotée à ce moment. Sinon c'est seulement l'ETF, utile à la comparaison mais pas à la courbe de valeur.
      const own = !!byDay[d] || !i || i === days.length - 1 || pos.some(p => quoted[p.key].has(d));
      if (!own && !quoted[etf].has(d)) return [];
      let flow = 0;
      if (byDay[d]) {
        pos = held[d];
        for (const t of byDay[d]) if (t.k === 'v') div += t.cash; else if (t.k === 't') flow -= t.cash;
        for (const [k, q] of gifts[d] || []) flow += q * later(k, d) * eur(k, d);
      }
      net += flow;
      const v = pos.reduce((x, p) => x + p.q * later(p.key, d) * eur(p.key, d), 0);
      return [{ d, own, v, q: pos.reduce((x, p) => x + p.q * later(p.key, d), 0), cost: pos.reduce((x, p) => x + p.cost, 0), flow, gain: v + div - net, etf: eur(etf, d) }];
    });
  },
  // Courbe d'une seule valeur (voir curve) -> prix d'une part en euros depuis l'achat. Après une revente totale, on repart du rachat.
  since(rows) {
    const l = rows.filter(r => r.own);
    // avg : prix moyen payé à ce moment-là, frais compris. L'achat de départ est placé à ce prix, pas au cours Yahoo : la courbe part de 0 %
    return l.slice(l.findLastIndex(r => !(r.q > 0)) + 1).map((r, i) => {
      const avg = r.cost > 0 ? r.cost / r.q : null, buy = r.flow > 0;
      return { d: r.d, p: !i && buy && avg ? avg : r.v / r.q, buy, avg };
    });
  },
  // Même argent, mêmes jours, mais tout dans l'ETF ; une vente y reprend la même part. Gains comptés depuis le jour numéro "from".
  versus(rows, from) {
    const base = from ? rows[from].gain : 0;
    let u = from ? rows[from].v / rows[from].etf : 0, net = from ? rows[from].v : 0;
    return rows.slice(from).map((r, i) => {
      if (i || !from) {
        if (r.flow > 0) { u += r.flow / r.etf; net += r.flow; }
        else if (r.flow < 0) { const part = -r.flow / (r.v - r.flow); net -= u * part * r.etf; u *= 1 - part; }
      }
      return { d: r.d, me: r.gain - base, etf: u * r.etf - net };
    });
  },
  // Fichier de sauvegarde -> données, ou null s'il est abîmé ou étranger
  backup(text) {
    let x; try { x = JSON.parse(text); } catch { return null; }
    const d = x?.data, s = v => typeof v === 'string', n = v => typeof v === 'number' && isFinite(v), o = v => !!v && typeof v === 'object' && !Array.isArray(v);
    if (x?.app !== 'La Cote' || !n(x.t) || !o(d)) return null;
    const list = (k, ok) => Array.isArray(d[k]) && d[k].every(e => o(e) && ok(e)), web = u => s(u) && /^https?:\/\//.test(u);
    const ok = list('watch', w => s(w.s) && s(w.n)) && list('alerts', a => s(a.id) && s(a.s) && s(a.n) && n(a.p) && ['>', '<', '%'].includes(a.op))
      && list('saved', a => web(a.url) && s(a.title)) && list('tx', t => s(t.id) && s(t.d) && !isNaN(Date.parse(t.d)) && s(t.n) && (s(t.s) || s(t.i)) && ['t', 'c', 'v'].includes(t.k) && n(t.q) && n(t.cash) && [t.fee, t.tax].every(v => v === undefined || n(v)))
      && o(d.conf) && Array.isArray(d.conf.off) && Array.isArray(d.conf.feeds) && d.conf.feeds.every(f => o(f) && s(f.id) && s(f.n) && s(f.u) && f.u.startsWith('https://'))
      && o(d.symOf) && Object.values(d.symOf).every(v => o(v) && s(v.s)) && o(d.alias) && Object.values(d.alias).every(v => o(v) && s(v.s) && s(v.n)) && n(d.txTime);
    const pairs = l => Array.isArray(l) && l.every(p => Array.isArray(p) && p.length === 2 && p.every(n)), c = d.cash;
    return ok && (c === undefined || o(c) && pairs(c.flows) && pairs(c.marks) && n(c.to)) ? { t: x.t, data: d } : null;
  },
  // Devise de cotation -> { fx: symbole du taux, k: diviseur }
  fx(c) { return c === 'EUR' ? { fx: '', k: 1 } : c === 'GBp' ? { fx: 'EURGBP=X', k: 100 } : { fx: 'EUR' + c + '=X', k: 1 }; },
  // Part des analystes qui conseillent d'acheter, aujourd'hui et il y a 3 mois
  trend(list) {
    const at = p => { const t = (list || []).find(x => x.period === p); if (!t) return null; const b = (t.strongBuy || 0) + (t.buy || 0), n = b + (t.hold || 0) + (t.sell || 0) + (t.strongSell || 0); return n ? Math.round(b / n * 100) : null; };
    const now = at('0m'), old = at('-3m');
    return now == null || old == null ? null : { now, old, dir: now - old >= 3 ? 1 : now - old <= -3 ? -1 : 0 };
  },
  // Dernier avis de chaque banque ; au moins les 3 derniers mois, un an s'il y en a peu
  banks(history, now) {
    const seen = new Set(), all = [];
    for (const h of [...(history || [])].sort((a, b) => b.epochGradeDate - a.epochGradeDate)) {
      if (!h.firm || seen.has(h.firm) || h.epochGradeDate < now - 365 * 86400) continue;
      seen.add(h.firm); all.push(h);
    }
    const recent = all.filter(h => h.epochGradeDate >= now - 90 * 86400);
    return recent.length >= 6 ? recent : all.slice(0, 6);
  },
  // Vrais achats et ventes des dirigeants sur 6 mois (ni dons, ni actions offertes par l'entreprise)
  insiders(list, now) {
    return (list || []).map(t => ({ who: t.filerName, job: t.filerRelation, n: t.shares?.raw, t: t.startDate?.raw, dir: /^(sale|sold)/i.test(t.transactionText) ? -1 : /^(purchase|bought)/i.test(t.transactionText) ? 1 : 0 }))
      .filter(t => t.dir && t.who && t.t >= now - 183 * 86400).sort((a, b) => b.t - a.t);
  },
  job(j) {
    return { 'Chief Executive Officer': 'Directeur général', 'Chief Financial Officer': 'Directeur financier', 'Chief Operating Officer': 'Directeur des opérations', 'Chief Technology Officer': 'Directeur technique', 'General Counsel': 'Directeur juridique', Director: 'Administrateur', Officer: 'Dirigeant', President: 'Président' }[j] || j || 'Dirigeant';
  },
  aboutAnalysts(title) { return /analyste|objectifs? de cours|recommandations? (de|à) (surpond|sous-pond|achat|acheter|vente|vendre|neutre|conserver)|surpond|sous-pond|dégradation d|\b(bernstein|goldman|jefferies|barclays|jp ?morgan|ubs|bofa|berenberg|oddo|deutsche bank|morgan stanley|citi|citigroup|hsbc|rbc|kepler)\b/i.test(title); },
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
