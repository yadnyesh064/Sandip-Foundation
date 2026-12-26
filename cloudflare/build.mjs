// Builds the Cloudflare version from the main source: copies lib/, routes/, config and public/ into build/ and applies
// small, asserted patches (so the Node version and the Cloudflare version cannot drift apart).
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url)), root = path.join(here, '..'), out = path.join(here, 'build');
fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true });
const cp = (a, b) => fs.cpSync(a, b, { recursive: true });
cp(path.join(root, 'lib'), path.join(out, 'lib')); cp(path.join(root, 'routes'), path.join(out, 'routes'));
cp(path.join(root, 'config.json'), path.join(out, 'config.json')); cp(path.join(root, 'public'), path.join(out, 'public'));
for (const f of ['worker.js', 'app.js']) cp(path.join(here, 'src', f), path.join(out, f));
fs.mkdirSync(path.join(out, 'node_modules/express'), { recursive: true });
cp(path.join(here, 'src/express.js'), path.join(out, 'node_modules/express/index.js'));
fs.writeFileSync(path.join(out, 'node_modules/express/package.json'), '{"name":"express","main":"index.js"}');
cp(path.join(here, 'src/mail.js'), path.join(out, 'lib/mail.js')); cp(path.join(here, 'src/files.js'), path.join(out, 'lib/files.js'));
cp(path.join(here, 'src/upload.js'), path.join(out, 'routes/upload.js'));
fs.rmSync(path.join(out, 'lib/backup.js'));
if (fs.existsSync(path.join(here, 'extra'))) for (const f of fs.readdirSync(path.join(here, 'extra'))) cp(path.join(here, 'extra', f), path.join(out, 'public', f)); // e.g. the Android app (Sparks.apk)
cp(path.join(here, 'src/assetlinks.json'), path.join(out, 'assetlinks.json'));

const patch = (file, edits) => {
  const p = path.join(out, file); let s = fs.readFileSync(p, 'utf8');
  for (const [a, b] of edits) {
    if (typeof a === 'string') { if (!s.includes(a)) throw new Error(`patch miss in ${file}: ${a.slice(0, 60)}`); s = s.replace(a, () => b); }
    else { if (!a.test(s)) throw new Error(`patch miss in ${file}: ${a}`); s = s.replace(a, () => b); }
  }
  fs.writeFileSync(p, s);
};

// ---- database: Durable Object SQLite (synchronous API, same shape as node:sqlite use here)
{
  const orig = fs.readFileSync(path.join(root, 'lib/db.js'), 'utf8');
  const a = orig.indexOf('db.exec(`\nCREATE TABLE IF NOT EXISTS users'), b = orig.indexOf('// Small helpers');
  if (a < 0 || b < 0) throw new Error('db.js layout changed');
  fs.writeFileSync(path.join(out, 'lib/db.js'), `// Durable Object SQLite storage (generated from lib/db.js by cloudflare/build.mjs)
const sql = () => globalThis.__sql;
const db = { exec: s => { const c = sql().exec(s); c.toArray(); } };
const norm = v => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v);
function initSchema() {
${orig.slice(a, b)}
  db.exec(\`CREATE TABLE IF NOT EXISTS files (name TEXT PRIMARY KEY, type TEXT NOT NULL, size INTEGER NOT NULL, created_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS file_chunks (name TEXT NOT NULL, idx INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY (name, idx));\`);
}
function init() { const kv = globalThis.__ctx.storage.kv; if (kv.get('schema') !== 3) { initSchema(); kv.put('schema', 3); } }
const exec = (s, p) => sql().exec(s, ...p.map(norm));
const q = {
  get: (s, ...p) => { for (const row of exec(s, p)) return row; return undefined; },
  all: (s, ...p) => exec(s, p).toArray(),
  run: (s, ...p) => { exec(s, p).toArray(); const r = sql().exec('SELECT changes() c, last_insert_rowid() id').one(); return { changes: r.c, lastInsertRowid: r.id }; },
  tx: fn => globalThis.__ctx.storage.transactionSync(fn),
};
module.exports = { db, q, init, DATA_DIR: '' };
`);
}

// ---- core: realtime over WebSockets, no timers at import, cheaper password hashing
{
  const p = path.join(out, 'lib/core.js'); let s = fs.readFileSync(p, 'utf8');
  const a = s.indexOf('// ---------- realtime (Server-Sent Events) ----------'), b = s.indexOf('// ---------- notifications ----------');
  if (a < 0 || b < 0) throw new Error('core.js layout changed');
  s = s.slice(0, a) + `// ---------- realtime (WebSockets held by the Durable Object) ----------
const sockets = id => globalThis.__ctx.getWebSockets('u' + id);
function push(userId, event, data) {
  const msg = JSON.stringify({ event, data });
  for (const ws of sockets(userId)) { try { ws.send(msg); } catch {} }
}
const addClient = () => {}, removeClient = () => {}, sseClients = new Map();

` + s.slice(b);
  fs.writeFileSync(p, s);
  patch('lib/core.js', [
    ['const isOnline = id => (sseClients.get(id)?.size || 0) > 0;', 'const isOnline = id => globalThis.__ctx.getWebSockets("u" + id).length > 0;'],
    ["setInterval(() => { const t = now(); for (const [k, b] of buckets) if (t > b.reset) buckets.delete(k); }, 60000).unref();", "const pruneBuckets = () => { const t = now(); for (const [k, b] of buckets) if (t > b.reset) buckets.delete(k); };"],
    ['  b.n++; buckets.set(key, b);', '  b.n++; buckets.set(key, b); if (buckets.size > 5000) pruneBuckets();'],
    ["const hash = crypto.scryptSync(pw, salt, 64);\n  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;",
      "const N = Number(process.env.SPARKS_SCRYPT_N) || 2048;\n  const hash = crypto.scryptSync(pw, salt, 64, { N, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });\n  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}$${N}`;"],
    ["const [alg, saltHex, hashHex] = String(stored).split('$');", "const [alg, saltHex, hashHex, nStr] = String(stored).split('$');"],
    ["const got = crypto.scryptSync(pw, Buffer.from(saltHex, 'hex'), expected.length);", "const got = crypto.scryptSync(pw, Buffer.from(saltHex, 'hex'), expected.length, { N: Number(nStr) || 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });"],
    // the config overrides read process.env at import time; the Durable Object fills process.env before importing, so this is fine
  ]);
}
patch('routes/chat.js', [[/\/\/ realtime stream\nr\.get\('\/stream'[\s\S]*?\n\}\);\n/, "// realtime stream: handled by the Durable Object (WebSocket upgrade on /api/stream)\nr.get('/stream', (req, res) => res.status(426).json({ error: 'Use a WebSocket connection.' }));\n"]]);
patch('routes/admin.js', [
  ["function unlink(url) { try { fs.unlinkSync(path.join(DATA_DIR, 'uploads', path.basename(url))); } catch {} }", "function unlink(url) { try { require('../lib/files').remove(url); } catch {} }"],
  [/\/\/ Download a consistent copy[\s\S]*?\n\}\)\);\n/, `// Export of the data as JSON (admins only; it contains emails and password hashes, so keep it private).
r.get('/admin/backup', wrap((req, res) => {
  C.rateLimit('backup:' + req.user.id, 6, 3600000);
  const skip = new Set(['sessions', 'files', 'file_chunks', 'email_codes', 'password_resets']);
  const dump = {};
  for (const t of q.all("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'")) if (!skip.has(t.name)) dump[t.name] = q.all('SELECT * FROM "' + t.name + '"');
  res.setHeader('content-disposition', 'attachment; filename="sparks-export-' + new Date().toISOString().slice(0, 10) + '.json"');
  res.json({ exportedAt: new Date().toISOString(), tables: dump });
}));
`],
]);
patch('public/js/views/admin.js', [['Backups are saved on the server every day. <a href="/api/admin/backup" download>Download a copy now</a> and keep it somewhere safe.', '<a href="/api/admin/backup" download>Download an export now</a> and keep it somewhere safe.']]);
patch('lib/legal.js', [['process.env.SPARKS_SMTP_USER', 'process.env.SPARKS_MAIL_FROM']]);
patch('public/js/main.js', [[/let es = null;\nfunction openSSE\(\) \{[\s\S]*?\nconst closeSSE = [^\n]*\n/, `let ws = null, wsTimer = null, wsPing = null, wsTry = 0;
function openSSE() {
  closeSSE();
  const sock = ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/api/stream');
  sock.onopen = () => { wsTry = 0; emit('rt:open'); wsPing = setInterval(() => { try { sock.send('ping'); } catch {} }, 30000); };
  sock.onmessage = e => {
    if (e.data === 'pong') return;
    let m; try { m = JSON.parse(e.data); } catch { return; }
    if (m.event === 'notification') { state.unread++; updateBadges(); }
    emit('rt:' + m.event, m.data);
  };
  sock.onclose = () => { clearInterval(wsPing); if (ws !== sock) return; ws = null; if (state.me) wsTimer = setTimeout(openSSE, Math.min(30000, 1000 * 2 ** wsTry++)); };
}
const closeSSE = () => { clearTimeout(wsTimer); clearInterval(wsPing); const s = ws; ws = null; if (s) { try { s.close(); } catch {} } };
`]]);
console.log('build ok');
