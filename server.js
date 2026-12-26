// Sparks Rizz server: Express + SQLite + Server-Sent Events. Start with `npm start`.
const express = require('express');
const path = require('path');
const fs = require('fs');
const { q, DATA_DIR } = require('./lib/db');
const C = require('./lib/core');

const app = express();
app.disable('x-powered-by');
// cloudflared / Caddy / nginx connect from the same machine, so trust forwarded headers from loopback only.
// Without this every visitor behind a tunnel shares one IP and the rate limits hit everyone at once.
app.set('trust proxy', process.env.SPARKS_TRUST_PROXY === '1' ? 1 : 'loopback');

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  next();
});

require('./lib/legal')(app);
app.get('/healthz', (req, res) => { try { q.get('SELECT 1 x'); res.json({ ok: true }); } catch { res.status(500).json({ ok: false }); } });

// uploads: long cache (names are random), correct types, byte-range support for video/audio comes from express.static
app.use('/uploads', express.static(path.join(DATA_DIR, 'uploads'), { maxAge: '30d', immutable: true, index: false, dotfiles: 'deny' }));
// Android app link file: put assetlinks.json in data/well-known/ (PWABuilder gives you this file) to hide the address bar in the APK
app.use('/.well-known', express.static(path.join(DATA_DIR, 'well-known'), { dotfiles: 'allow', index: false, maxAge: '5m' }));
app.use(express.static(path.join(__dirname, 'public'), { maxAge: 0, etag: true }));

const api = express.Router();
api.use(C.csrfGuard);
api.use('/', require('./routes/upload'));          // raw body, so it must come before the JSON parser
api.use(express.json({ limit: '256kb' }));
api.use('/', require('./routes/auth'));
api.use('/', require('./routes/users'));
api.use('/', require('./routes/discover'));
api.use('/', require('./routes/chat'));
api.use('/', require('./routes/posts'));
api.use('/', require('./routes/stories'));
api.use('/', require('./routes/campus'));
api.use('/', require('./routes/love'));
api.use('/', require('./routes/admin'));
api.use((req, res) => res.status(404).json({ error: 'Not found.' }));
app.use('/api', api);

// single-page app: every other path serves the shell
app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Malformed request.' });
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'That file is too large.' });
  if (err instanceof C.HttpError) return res.status(err.status).json({ error: err.message });
  console.error(err);
  res.status(500).json({ error: 'Something went wrong on our side. Please try again.' });
});

// housekeeping: expired stories, sessions, hang-outs, and their files
function sweep() {
  const t = Date.now();
  const old = q.all('SELECT url, drawing, music FROM stories WHERE expires_at < ?', t - 3600000);
  q.run('DELETE FROM stories WHERE expires_at < ?', t - 3600000);
  q.run('DELETE FROM sessions WHERE expires_at < ?', t);
  q.run('DELETE FROM checkins WHERE expires_at < ?', t);
  for (const s of old) {
    const files = [s.url, s.drawing];
    try { const m = JSON.parse(s.music); if (m?.source === 'upload') files.push(m.previewUrl); } catch {}
    for (const f of files.filter(Boolean)) {
      const stillUsed = q.get('SELECT 1 x FROM post_media WHERE url=? UNION SELECT 1 FROM users WHERE avatar=? LIMIT 1', f, f);
      if (!stillUsed) fs.rm(path.join(DATA_DIR, f), { force: true }, () => {});
    }
  }
}
const backup = require('./lib/backup');
function dailyBackup() { try { backup.daily(); } catch (e) { console.error('Backup failed:', e.message); } }
sweep(); dailyBackup();
setInterval(() => { sweep(); dailyBackup(); }, 30 * 60000).unref();

const port = Number(process.env.PORT) || C.config.port;
if (require.main === module) {
  app.listen(port, () => console.log(`\n  ${C.config.appName} is running at http://localhost:${port}\n`));
}
module.exports = app;
