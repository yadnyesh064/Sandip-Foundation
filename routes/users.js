const express = require('express');
const { q } = require('../lib/db');
const C = require('../lib/core');
const { fail, wrap, clean, now } = C;

const r = express.Router();
r.use(C.requireAuth);

function getUser(username, me) {
  const u = q.get('SELECT * FROM users WHERE username = ?', String(username).replace(/^@/, ''));
  if (!u || (u.id !== me.id && C.isBlocked(me.id, u.id))) fail(404, 'This profile is not available.');
  return u;
}

r.get('/users/:username', wrap((req, res) => {
  const u = getUser(req.params.username, req.user);
  const p = C.userProfile(u, req.user.id);
  p.blocked = !!q.get('SELECT 1 x FROM blocks WHERE blocker_id=? AND blocked_id=?', req.user.id, u.id);
  res.json({ user: p });
}));

const withFollowState = (rows, me) => rows.map(u => ({
  ...C.userBrief(u), bio: u.bio, hasStory: C.hasActiveStory(u.id), unseenStory: C.hasUnseenStory(u.id, me),
  following: !!q.get('SELECT 1 x FROM follows WHERE follower_id=? AND followee_id=?', me, u.id),
}));

r.get('/users/:username/followers', wrap((req, res) => {
  const u = getUser(req.params.username, req.user);
  const hidden = C.blockedIds(req.user.id);
  const rows = q.all(`SELECT u.* FROM follows f JOIN users u ON u.id=f.follower_id WHERE f.followee_id=? ORDER BY f.created_at DESC LIMIT 200`, u.id)
    .filter(x => !hidden.includes(x.id));
  res.json({ users: withFollowState(rows, req.user.id) });
}));
r.get('/users/:username/following', wrap((req, res) => {
  const u = getUser(req.params.username, req.user);
  const hidden = C.blockedIds(req.user.id);
  const rows = q.all(`SELECT u.* FROM follows f JOIN users u ON u.id=f.followee_id WHERE f.follower_id=? ORDER BY f.created_at DESC LIMIT 200`, u.id)
    .filter(x => !hidden.includes(x.id));
  res.json({ users: withFollowState(rows, req.user.id) });
}));

r.post('/users/:username/follow', wrap((req, res) => {
  const u = getUser(req.params.username, req.user);
  if (u.id === req.user.id) fail(400, "You can't follow yourself.");
  const r1 = q.run('INSERT OR IGNORE INTO follows (follower_id, followee_id, created_at) VALUES (?,?,?)', req.user.id, u.id, now());
  if (r1.changes) C.notify(u.id, req.user.id, 'follow', 'user', req.user.id);
  res.json({ following: true });
}));
r.delete('/users/:username/follow', wrap((req, res) => {
  const u = getUser(req.params.username, req.user);
  q.run('DELETE FROM follows WHERE follower_id=? AND followee_id=?', req.user.id, u.id);
  res.json({ following: false });
}));

r.post('/users/:username/block', wrap((req, res) => {
  const u = getUser(req.params.username, req.user);
  if (u.id === req.user.id) fail(400, "You can't block yourself.");
  q.tx(() => {
    q.run('INSERT OR IGNORE INTO blocks (blocker_id, blocked_id, created_at) VALUES (?,?,?)', req.user.id, u.id, now());
    q.run('DELETE FROM follows WHERE (follower_id=? AND followee_id=?) OR (follower_id=? AND followee_id=?)', req.user.id, u.id, u.id, req.user.id);
    const [a, b] = C.pair(req.user.id, u.id);
    q.run('DELETE FROM matches WHERE a_id=? AND b_id=?', a, b);
  });
  res.json({ blocked: true });
}));
r.delete('/users/:username/block', wrap((req, res) => {
  const u = q.get('SELECT id FROM users WHERE username=?', req.params.username);
  if (u) q.run('DELETE FROM blocks WHERE blocker_id=? AND blocked_id=?', req.user.id, u.id);
  res.json({ blocked: false });
}));
r.get('/blocks', (req, res) => {
  res.json({ users: q.all('SELECT u.id, u.username, u.name, u.avatar FROM blocks b JOIN users u ON u.id=b.blocked_id WHERE b.blocker_id=? ORDER BY b.created_at DESC', req.user.id) });
});

r.post('/report', wrap((req, res) => {
  const { type, id, reason } = req.body || {};
  if (!['user', 'post', 'comment', 'story', 'confession', 'message'].includes(type)) fail(400, 'Unknown report type.');
  q.run('INSERT INTO reports (reporter_id, target_type, target_id, reason, created_at) VALUES (?,?,?,?,?)',
    req.user.id, type, Number(id) || 0, clean(reason, 300), now());
  res.json({ ok: true });
}));

r.get('/search', wrap((req, res) => {
  const term = clean(req.query.q, 40).replace(/^[@#]/, '');
  if (term.length < 1) return res.json({ users: [], tags: [] });
  const like = `%${term.replace(/[%_\\]/g, m => '\\' + m)}%`;
  const hidden = C.blockedIds(req.user.id);
  const users = q.all(`SELECT * FROM users WHERE onboarded=1 AND id<>? AND (username LIKE ? ESCAPE '\\' OR name LIKE ? ESCAPE '\\')
      ORDER BY (username LIKE ? ESCAPE '\\') DESC, name LIMIT 30`, req.user.id, like, like, like.slice(1))
    .filter(u => !hidden.includes(u.id));
  const tags = q.all(`SELECT tag, COUNT(*) n FROM post_tags WHERE tag LIKE ? ESCAPE '\\' GROUP BY tag ORDER BY n DESC LIMIT 10`, like.slice(1));
  res.json({ users: withFollowState(users, req.user.id), tags });
}));

// People worth following: same institute first, then everyone else with activity.
r.get('/suggestions', (req, res) => {
  const me = req.user, hidden = C.blockedIds(me.id);
  const rows = q.all(`SELECT * FROM users WHERE onboarded=1 AND id<>?
      AND id NOT IN (SELECT followee_id FROM follows WHERE follower_id=?)
      ORDER BY (institute = ?) DESC, (SELECT COUNT(*) FROM follows WHERE followee_id=users.id) DESC, last_seen DESC LIMIT 20`,
    me.id, me.id, me.institute || '').filter(u => !hidden.includes(u.id)).slice(0, 12);
  res.json({ users: withFollowState(rows, me.id).map((u, i) => ({ ...u, institute: rows[i].institute })) });
});

module.exports = r;
