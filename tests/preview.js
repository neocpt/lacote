// Aperçu sur PC : node tests/preview.js puis http://localhost:8123 (utilise les vrais cours)
const http = require('http'), fs = require('fs'), path = require('path'), root = path.join(__dirname, '../app/src/main/assets');
const T = { html: 'text/html', js: 'text/javascript', css: 'text/css' };
http.createServer(async (q, r) => {
  const u = new URL(q.url, 'http://x');
  try {
    if (u.pathname === '/proxy') {
      const a = u.searchParams.get('url');
      if (!a.startsWith('https://')) throw 0;
      const h = { 'User-Agent': 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36' };
      let extra = '';
      if (u.searchParams.has('crumb')) {
        h.cookie = (await fetch('https://fc.yahoo.com/', { headers: h })).headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
        extra = '&crumb=' + encodeURIComponent(await (await fetch('https://query1.finance.yahoo.com/v1/test/getcrumb', { headers: h })).text());
      }
      const x = await fetch(a + extra, { headers: h });
      r.writeHead(x.status, { 'content-type': 'text/plain; charset=utf-8' }); return r.end(await x.text());
    }
    const f = path.basename(u.pathname) || 'index.html';
    const body = fs.readFileSync(path.join(root, f));
    r.writeHead(200, { 'content-type': T[f.split('.').pop()] + '; charset=utf-8', 'cache-control': 'no-store' }); r.end(body);
  } catch { r.writeHead(404); r.end(); }
}).listen(8123, '127.0.0.1');
