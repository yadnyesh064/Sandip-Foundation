// Moderation: review reports, remove content, suspend accounts. Admins are listed in SPARKS_ADMINS (usernames or emails).
const express = require('express');
const fs = require('fs');
const path = require('path');
const { q, DATA_DIR } = require('../lib/db');
const C = require('../lib/core');
const { fail, wrap, now } = C;

const r = express.Router();
r.use(C.requireAuth, C.requireAdmin);

r.get('/admin/overview', (req, res) => {
  const n = sql => q.get(sql).n;
  res.json({
    users: n('SELECT COUNT(*) n FROM users'), newUsers7d: q.get('SELECT COUNT(*) n FROM users WHERE created_at>?', now() - 7 * C.DAY).n,
    posts: n('SELECT COUNT(*) n FROM posts'), matches: n('SELECT COUNT(*) n FROM matches'), messages: n('SELECT COUNT(*) n FROM messages'),
    openReports: n("SELECT COUNT(*) n FROM reports WHERE status='open'"), banned: n('SELECT COUNT(*) n FROM users WHERE banned=1'),
  });
});

// who owns the reported thing, plus a short preview an admin can judge
function describe(rep) {
  const id = rep.target_id; let owner = null, preview = {};
  if (rep.target_type === 'user') { owner = id; const u = q.get('SELECT * FROM users WHERE id=?', id); if (u) preview = { text: u.bio || '', avatar: u.avatar, name: u.name }; }
  if (rep.target_type === 'post') { const p = q.get('SELECT * FROM posts WHERE id=?', id); if (p) { owner = p.user_id; preview = { text: p.caption, media: q.get('SELECT url, type FROM post_media WHERE post_id=? ORDER BY pos LIMIT 1', id) }; } }
  if (rep.target_type === 'comment') { const c = q.get('SELECT * FROM comments WHERE id=?', id); if (c) { owner = c.user_id; preview = { text: c.body }; } }
  if (rep.target_type === 'story') { const s = q.get('SELECT * FROM stories WHERE id=?', id); if (s) { owner = s.user_id; preview = { media: { url: s.url, type: s.type }, text: s.caption }; } }
  if (rep.target_type === 'confession') { const c = q.get('SELECT * FROM confessions WHERE id=?', id); if (c) { owner = c.user_id; preview = { text: c.body }; } }
  if (rep.target_type === 'message') { const m = q.get('SELECT * FROM messages WHERE id=?', id); if (m) { owner = m.sender_id; preview = { text: m.deleted ? '' : m.body, media: m.kind === 'image' ? { url: m.media, type: 'image' } : null }; } }
  const ownerRow = owner && q.get('SELECT id, username, name, avatar, banned FROM users WHERE id=?', owner);
  // confessions are anonymous to other students; admins see only that it exists, not who wrote it
  const anon = rep.target_type === 'confession';
  return { gone: !Object.keys(preview).length, preview, owner: ownerRow && !anon ? { id: ownerRow.id, username: ownerRow.username, name: ownerRow.name, avatar: ownerRow.avatar, banned: !!ownerRow.banned } : null, canBan: !!ownerRow };
}

r.get('/admin/reports', (req, res) => {
  const status = req.query.status === 'done' ? 'done' : 'open';
  const rows = q.all('SELECT * FROM reports WHERE status=? ORDER BY id DESC LIMIT 100', status);
  res.json({ reports: rows.map(rep => ({
    id: rep.id, type: rep.target_type, targetId: rep.target_id, reason: rep.reason, createdAt: rep.created_at, status: rep.status,
    reporter: rep.reporter_id ? C.userBriefById(rep.reporter_id) : null, ...describe(rep),
    others: q.get("SELECT COUNT(*) n FROM reports WHERE target_type=? AND target_id=? AND id<>?", rep.target_type, rep.target_id, rep.id).n,
  })) });
});

function removeTarget(type, id) {
  if (type === 'post') { for (const m of q.all('SELECT url FROM post_media WHERE post_id=?', id)) unlink(m.url); q.run('DELETE FROM posts WHERE id=?', id); }
  else if (type === 'comment') q.run('DELETE FROM comments WHERE id=?', id);
  else if (type === 'story') { const s = q.get('SELECT url FROM stories WHERE id=?', id); if (s) unlink(s.url); q.run('DELETE FROM stories WHERE id=?', id); }
  else if (type === 'confession') q.run('DELETE FROM confessions WHERE id=?', id);
  else if (type === 'message') q.run("UPDATE messages SET deleted=1, body='', media=NULL WHERE id=?", id);
}
function unlink(url) { try { fs.unlinkSync(path.join(DATA_DIR, 'uploads', path.basename(url))); } catch {} }
function ban(userId, on) {
  q.run('UPDATE users SET banned=? WHERE id=?', on ? 1 : 0, userId);
  if (on) { q.run('DELETE FROM sessions WHERE user_id=?', userId); q.run('UPDATE users SET discoverable=0 WHERE id=?', userId); }
}

r.post('/admin/reports/:id', wrap((req, res) => {
  const rep = q.get('SELECT * FROM reports WHERE id=?', Number(req.params.id));
  if (!rep) fail(404, 'Report not found.');
  const action = req.body?.action;
  if (!['dismiss', 'remove', 'ban'].includes(action)) fail(400, 'Unknown action.');
  const info = describe(rep);
  q.tx(() => {
    if (action === 'remove' && rep.target_type !== 'user') removeTarget(rep.target_type, rep.target_id);
    if (action === 'remove' && rep.target_type === 'user') fail(400, 'Use Suspend for accounts.');
    if (action === 'ban') {
      if (!info.canBan) fail(400, 'This account no longer exists.');
      const ownerId = rep.target_type === 'user' ? rep.target_id : ownerOf(rep);
      if (ownerId === req.user.id) fail(400, 'You cannot suspend yourself.');
      ban(ownerId, true); if (rep.target_type !== 'user') removeTarget(rep.target_type, rep.target_id);
    }
    q.run("UPDATE reports SET status='done', resolved_at=? WHERE target_type=? AND target_id=? AND status='open'", now(), rep.target_type, rep.target_id);
  });
  res.json({ ok: true });
}));
function ownerOf(rep) {
  const t = { post: 'SELECT user_id u FROM posts WHERE id=?', comment: 'SELECT user_id u FROM comments WHERE id=?', story: 'SELECT user_id u FROM stories WHERE id=?',
    confession: 'SELECT user_id u FROM confessions WHERE id=?', message: 'SELECT sender_id u FROM messages WHERE id=?' }[rep.target_type];
  return t ? q.get(t, rep.target_id)?.u : null;
}

r.get('/admin/users', (req, res) => {
  const term = String(req.query.q || '').trim().slice(0, 40).replace(/[%_]/g, '');
  const rows = term
    ? q.all("SELECT id, username, name, email, avatar, banned, created_at FROM users WHERE username LIKE ? OR name LIKE ? OR email LIKE ? ORDER BY id DESC LIMIT 30", `%${term}%`, `%${term}%`, `%${term}%`)
    : q.all('SELECT id, username, name, email, avatar, banned, created_at FROM users WHERE banned=1 ORDER BY id DESC LIMIT 30');
  res.json({ users: rows.map(u => ({ ...u, banned: !!u.banned, reports: q.get("SELECT COUNT(*) n FROM reports WHERE target_type='user' AND target_id=?", u.id).n })) });
});
r.post('/admin/users/:id/ban', wrap((req, res) => {
  const id = Number(req.params.id);
  if (id === req.user.id) fail(400, 'You cannot suspend yourself.');
  if (!q.get('SELECT 1 x FROM users WHERE id=?', id)) fail(404, 'User not found.');
  ban(id, !!req.body?.banned);
  res.json({ ok: true });
}));

// Download a consistent copy of the database (admins only; it contains emails and password hashes, so keep it private).
r.get('/admin/backup', wrap((req, res) => {
  C.rateLimit('backup:' + req.user.id, 6, 3600000);
  const file = require('../lib/backup').fresh();
  res.download(file, `sparks-backup-${new Date().toISOString().slice(0, 10)}.db`, () => fs.rm(file, { force: true }, () => {}));
}));

module.exports = r;
