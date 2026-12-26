// Sparks Rizz on Cloudflare: the same routes as server.js, wired to the small Express shim and the Durable Object's SQLite.
const express = require('express');
const db = require('./lib/db');
const { q } = db;
const C = require('./lib/core');
const files = require('./lib/files');

const app = express();
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  next();
});
require('./lib/legal')(app);
app.get('/healthz', (req, res) => { try { q.get('SELECT 1 x'); res.json({ ok: true }); } catch { res.status(500).json({ ok: false }); } });
// Digital Asset Links: lets the Android app open full screen without a browser address bar
app.get('/.well-known/assetlinks.json', (req, res) => res.json(require('./assetlinks.json')));
if (process.env.SPARKS_MAIL_TEST) app.get('/api/__lastmail', (req, res) => res.json(globalThis.__lastMail || {}));

const api = express.Router();
api.use(C.csrfGuard);
api.use('/', require('./routes/upload'));
api.use(express.json({ limit: 256 * 1024 }));
api.use('/', require('./routes/auth'), require('./routes/users'), require('./routes/discover'), require('./routes/chat'), require('./routes/posts'), require('./routes/stories'), require('./routes/campus'), require('./routes/love'), require('./routes/admin'));
api.use((req, res) => res.status(404).json({ error: 'Not found.' }));
app.use('/api', api);

function onError(err, req, res) {
  if (err && err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Malformed request.' });
  if (err && err.type === 'entity.too.large') return res.status(413).json({ error: 'That file is too large.' });
  if (err instanceof C.HttpError) return res.status(err.status).json({ error: err.message });
  console.error(err && err.stack || err);
  res.status(500).json({ error: 'Something went wrong on our side. Please try again.' });
}

// uploaded files, with byte ranges (Safari needs them for audio and video)
function serveFile(request, name) {
  const m = /^[a-f0-9]{32}\.\w+$/.test(name) && files.meta(name);
  if (!m) return new Response('Not found', { status: 404 });
  const h = { 'content-type': m.type, 'cache-control': 'public, max-age=2592000, immutable', 'x-content-type-options': 'nosniff', 'accept-ranges': 'bytes' };
  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('range') || '');
  if (range && (range[1] || range[2])) {
    let start = range[1] === '' ? Math.max(0, m.size - Number(range[2])) : Number(range[1]);
    let end = range[1] === '' || range[2] === '' ? m.size - 1 : Math.min(Number(range[2]), m.size - 1);
    if (start > end || start >= m.size) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${m.size}` } });
    return new Response(files.read(name, start, end), { status: 206, headers: { ...h, 'content-range': `bytes ${start}-${end}/${m.size}`, 'content-length': String(end - start + 1) } });
  }
  if (request.method === 'HEAD') return new Response(null, { headers: { ...h, 'content-length': String(m.size) } });
  return new Response(files.read(name, 0, Math.max(0, m.size - 1)), { headers: { ...h, 'content-length': String(m.size) } });
}

// housekeeping: expired stories, sessions, hang-outs and their files (runs lazily, at most every 10 minutes)
let lastSweep = 0;
function sweep() {
  const t = Date.now();
  if (t - lastSweep < 600000) return; lastSweep = t;
  const old = q.all('SELECT url, drawing, music FROM stories WHERE expires_at < ?', t - 3600000);
  q.run('DELETE FROM stories WHERE expires_at < ?', t - 3600000);
  q.run('DELETE FROM sessions WHERE expires_at < ?', t);
  q.run('DELETE FROM checkins WHERE expires_at < ?', t);
  for (const s of old) {
    const list = [s.url, s.drawing];
    try { const m = JSON.parse(s.music); if (m?.source === 'upload') list.push(m.previewUrl); } catch {}
    for (const f of list.filter(Boolean)) {
      const used = q.get('SELECT 1 x FROM post_media WHERE url=? UNION SELECT 1 FROM users WHERE avatar=? LIMIT 1', f, f);
      if (!used) files.remove(f);
    }
  }
}

async function handle(request) {
  const url = new URL(request.url);
  try { sweep(); } catch (e) { console.error('sweep failed', e.message); }
  if (url.pathname.startsWith('/uploads/')) return serveFile(request, url.pathname.slice(9));
  const headers = {}; request.headers.forEach((v, k) => { headers[k] = v; });
  const query = {}; for (const [k, v] of url.searchParams) query[k] = v;
  const rawBody = ['GET', 'HEAD'].includes(request.method) ? null : await request.arrayBuffer();
  return new Promise(resolve => {
    const res = new express.Res(resolve);
    const req = { method: request.method, originalUrl: url.pathname + url.search, path: url.pathname, query, headers, rawBody, body: undefined, params: {},
      ip: headers['cf-connecting-ip'] || '0.0.0.0', secure: url.protocol === 'https:' };
    app(req, res, err => err ? onError(err, req, res) : res.status(404).send('Not found'));
  });
}

function init() { db.init(); }
module.exports = { handle, init, C };
