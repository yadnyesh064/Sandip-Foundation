const express = require('express');
const { q } = require('../lib/db');
const C = require('../lib/core');
const V = require('../lib/validate');
const { fail, wrap, clean, now, jparse } = C;

const r = express.Router();
r.use(C.requireAuth);

function storyOut(s, me) {
  const v = q.get('SELECT liked FROM story_views WHERE story_id=? AND viewer_id=?', s.id, me);
  const out = {
    id: s.id, userId: s.user_id, url: s.url, type: s.type, filter: jparse(s.filter, null), overlays: jparse(s.overlays, []),
    drawing: s.drawing, music: jparse(s.music, null), caption: s.caption, createdAt: s.created_at, expiresAt: s.expires_at, duration: s.duration || 5,
    seen: !!v, liked: !!(v && v.liked), mine: s.user_id === me,
  };
  if (s.user_id === me) {
    out.viewCount = q.get('SELECT COUNT(*) n FROM story_views WHERE story_id=?', s.id).n;
    out.likeCount = q.get('SELECT COUNT(*) n FROM story_views WHERE story_id=? AND liked=1', s.id).n;
  }
  return out;
}

r.post('/stories', wrap((req, res) => {
  const me = req.user.id, b = req.body || {};
  C.rateLimit('story:' + me, 40, 3600000);
  const url = V.mediaUrl(b.url);
  if (!/\.(jpg|png|webp|gif|mp4|webm)$/.test(url)) fail(400, 'Stories can only contain photos and videos.');
  const music = V.music(b.music);
  const duration = Math.round(V.num(b.duration, 3, 90, 5)); // how many seconds each viewer sees it
  const info = q.run(`INSERT INTO stories (user_id, url, type, filter, overlays, drawing, music, caption, created_at, expires_at, duration) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    me, url, /\.(mp4|webm)$/.test(url) ? 'video' : 'image', JSON.stringify(V.filter(b.filter)), JSON.stringify(V.overlays(b.overlays)),
    b.drawing ? V.mediaUrl(b.drawing) : null, music ? JSON.stringify(music) : null, clean(b.caption, 200), now(), now() + C.DAY, duration);
  const s = q.get('SELECT * FROM stories WHERE id=?', Number(info.lastInsertRowid));
  for (const o of V.overlays(b.overlays)) {
    if (o.t !== 'mention') continue;
    const u = q.get('SELECT id FROM users WHERE username=?', o.text);
    if (u) C.notify(u.id, me, 'story_mention', 'story', s.id);
  }
  res.json({ story: storyOut(s, me) });
}));

// People with live stories: you, then people you follow or matched with, unseen first.
r.get('/stories/tray', (req, res) => {
  const me = req.user.id, hidden = C.blockedIds(me);
  const rows = q.all(`SELECT DISTINCT u.id, u.username, u.name, u.avatar FROM stories s JOIN users u ON u.id=s.user_id
    WHERE s.expires_at>? AND u.id<>? AND (
      u.id IN (SELECT followee_id FROM follows WHERE follower_id=?)
      OR u.id IN (SELECT CASE WHEN a_id=? THEN b_id ELSE a_id END FROM matches WHERE (a_id=? OR b_id=?) AND kind='match'))`, now(), me, me, me, me, me)
    .filter(u => !hidden.includes(u.id))
    .map(u => ({ ...C.userBrief(u), unseen: C.hasUnseenStory(u.id, me), latest: q.get('SELECT MAX(created_at) t FROM stories WHERE user_id=? AND expires_at>?', u.id, now()).t }))
    .sort((a, b) => (b.unseen - a.unseen) || (b.latest - a.latest));
  res.json({ me: { hasStory: C.hasActiveStory(me), unseen: false }, users: rows });
});

r.get('/users/:username/stories', wrap((req, res) => {
  const me = req.user.id;
  const u = q.get('SELECT * FROM users WHERE username=?', req.params.username);
  if (!u || (u.id !== me && C.isBlocked(me, u.id))) fail(404, 'This profile is not available.');
  const rows = q.all('SELECT * FROM stories WHERE user_id=? AND expires_at>? ORDER BY id ASC', u.id, now());
  const mt = u.id === me ? null : C.matchBetween(me, u.id);
  res.json({ user: { ...C.userBrief(u), matchId: mt ? mt.id : null }, stories: rows.map(s => storyOut(s, me)) });
}));

function liveStory(id) {
  const s = q.get('SELECT * FROM stories WHERE id=? AND expires_at>?', Number(id), now());
  if (!s) fail(404, 'This story has expired.');
  return s;
}

r.post('/stories/:id/view', wrap((req, res) => {
  const s = liveStory(req.params.id);
  if (s.user_id !== req.user.id && !C.isBlocked(req.user.id, s.user_id))
    q.run('INSERT OR IGNORE INTO story_views (story_id, viewer_id, created_at) VALUES (?,?,?)', s.id, req.user.id, now());
  res.json({ ok: true });
}));

r.post('/stories/:id/like', wrap((req, res) => {
  const s = liveStory(req.params.id);
  if (s.user_id === req.user.id) fail(400, "You can't like your own story.");
  q.run('INSERT OR IGNORE INTO story_views (story_id, viewer_id, created_at) VALUES (?,?,?)', s.id, req.user.id, now());
  const cur = q.get('SELECT liked FROM story_views WHERE story_id=? AND viewer_id=?', s.id, req.user.id).liked;
  q.run('UPDATE story_views SET liked=? WHERE story_id=? AND viewer_id=?', cur ? 0 : 1, s.id, req.user.id);
  if (!cur) C.notify(s.user_id, req.user.id, 'story_like', 'story', s.id);
  res.json({ liked: !cur });
}));

r.get('/stories/:id/viewers', wrap((req, res) => {
  const s = liveStory(req.params.id);
  if (s.user_id !== req.user.id) fail(403, 'Only the owner can see who viewed a story.');
  const rows = q.all('SELECT u.id, u.username, u.name, u.avatar, v.liked, v.created_at at FROM story_views v JOIN users u ON u.id=v.viewer_id WHERE v.story_id=? ORDER BY v.created_at DESC', s.id);
  res.json({ viewers: rows.map(x => ({ ...C.userBrief(x), liked: !!x.liked, at: x.at })) });
}));

r.delete('/stories/:id', wrap((req, res) => {
  const s = q.get('SELECT * FROM stories WHERE id=?', Number(req.params.id));
  if (!s || s.user_id !== req.user.id) fail(404, 'Story not found.');
  q.run('DELETE FROM stories WHERE id=?', s.id);
  res.json({ ok: true });
}));

module.exports = r;
