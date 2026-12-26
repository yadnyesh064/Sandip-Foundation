const express = require('express');
const { q } = require('../lib/db');
const C = require('../lib/core');
const { config, fail, wrap, clean, now } = C;

const r = express.Router();
r.use(C.requireAuth);

// ---------- notifications ----------
const NOTIF_TEXT = {
  like: 'liked your post', comment: 'commented on your post', reply: 'replied to your comment', mention: 'mentioned you',
  follow: 'started following you', match: 'You and {name} matched', crush: 'liked your profile', spark: 'sent you a Spark',
  story_like: 'liked your story', secret_admirer: 'Someone on campus has a secret crush on you', story_mention: 'mentioned you in their story',
};
r.get('/notifications', (req, res) => {
  const me = req.user.id, hidden = C.blockedIds(me);
  const rows = q.all('SELECT * FROM notifications WHERE user_id=? ORDER BY id DESC LIMIT 80', me)
    .filter(n => !n.actor_id || !hidden.includes(n.actor_id));
  res.json({
    notifications: rows.map(n => ({
      id: n.id, type: n.type, text: n.text, refType: n.ref_type, refId: n.ref_id, createdAt: n.created_at, read: !!n.read_at,
      actor: n.actor_id ? C.userBriefById(n.actor_id) : null, label: NOTIF_TEXT[n.type] || '',
      thumb: n.ref_type === 'post' ? (q.get('SELECT url, type FROM post_media WHERE post_id=? ORDER BY pos LIMIT 1', n.ref_id) || null) : null,
    })),
  });
});
r.post('/notifications/read', (req, res) => {
  q.run('UPDATE notifications SET read_at=? WHERE user_id=? AND read_at IS NULL', now(), req.user.id);
  res.json({ ok: true });
});

// ---------- confessions (anonymous: author id is never sent to anyone) ----------
const confessionOut = (c, me) => ({
  id: c.id, body: c.body, createdAt: c.created_at, mine: c.user_id === me,
  likes: q.get('SELECT COUNT(*) n FROM confession_likes WHERE confession_id=?', c.id).n,
  liked: !!q.get('SELECT 1 x FROM confession_likes WHERE confession_id=? AND user_id=?', c.id, me),
});
r.get('/confessions', (req, res) => {
  const hidden = C.blockedIds(req.user.id);
  const rows = q.all('SELECT * FROM confessions ORDER BY id DESC LIMIT 60').filter(c => !hidden.includes(c.user_id));
  res.json({ confessions: rows.map(c => confessionOut(c, req.user.id)) });
});
r.post('/confessions', wrap((req, res) => {
  C.rateLimit('conf:' + req.user.id, 5, 3600000);
  const body = clean(req.body?.body, 600);
  if (body.length < 3) fail(400, 'Write your confession first.');
  const info = q.run('INSERT INTO confessions (user_id, body, created_at) VALUES (?,?,?)', req.user.id, body, now());
  res.json({ confession: confessionOut(q.get('SELECT * FROM confessions WHERE id=?', Number(info.lastInsertRowid)), req.user.id) });
}));
r.post('/confessions/:id/like', wrap((req, res) => {
  const c = q.get('SELECT * FROM confessions WHERE id=?', Number(req.params.id));
  if (!c) fail(404, 'Confession not found.');
  const had = q.get('SELECT 1 x FROM confession_likes WHERE confession_id=? AND user_id=?', c.id, req.user.id);
  if (had) q.run('DELETE FROM confession_likes WHERE confession_id=? AND user_id=?', c.id, req.user.id);
  else q.run('INSERT INTO confession_likes (confession_id, user_id) VALUES (?,?)', c.id, req.user.id);
  res.json({ liked: !had, likes: q.get('SELECT COUNT(*) n FROM confession_likes WHERE confession_id=?', c.id).n });
}));
r.delete('/confessions/:id', wrap((req, res) => {
  const r1 = q.run('DELETE FROM confessions WHERE id=? AND user_id=?', Number(req.params.id), req.user.id);
  if (!r1.changes) fail(404, 'Confession not found.');
  res.json({ ok: true });
}));

// ---------- hangouts: check in to a campus spot for 3 hours ----------
r.get('/hangouts', (req, res) => {
  const me = req.user.id, hidden = C.blockedIds(me);
  const rows = q.all('SELECT c.*, u.username, u.name, u.avatar FROM checkins c JOIN users u ON u.id=c.user_id WHERE c.expires_at>? ORDER BY c.created_at DESC', now())
    .filter(c => !hidden.includes(c.user_id));
  const spots = config.spots.map(name => ({
    name,
    people: rows.filter(c => c.spot === name).map(c => ({ id: c.user_id, username: c.username, name: c.name, avatar: c.avatar, note: c.note, at: c.created_at })),
  }));
  const mine = rows.find(c => c.user_id === me);
  res.json({ spots, mine: mine ? { spot: mine.spot, note: mine.note, expiresAt: mine.expires_at } : null });
});
r.post('/hangouts/checkin', wrap((req, res) => {
  const spot = clean(req.body?.spot, 60);
  if (!config.spots.includes(spot)) fail(400, 'Choose a spot from the list.');
  q.run('INSERT OR REPLACE INTO checkins (user_id, spot, note, created_at, expires_at) VALUES (?,?,?,?,?)', req.user.id, spot, clean(req.body?.note, 80), now(), now() + 3 * 3600000);
  res.json({ ok: true });
}));
r.delete('/hangouts/checkin', (req, res) => { q.run('DELETE FROM checkins WHERE user_id=?', req.user.id); res.json({ ok: true }); });

// ---------- music search: iTunes and Deezer, both give free 30-second previews ----------
// iTunes limits how many searches one IP can make, so a shared server can get blocked. Deezer is asked as well
// and the two lists are merged; if one provider is down, the other still answers.
const musicCache = new Map();
async function getJson(url) {
  const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 6000);
  try {
    const resp = await fetch(url, { signal: ctl.signal, headers: { accept: 'application/json' } });
    if (!resp.ok) throw new Error('status ' + resp.status);
    return await resp.json();
  } finally { clearTimeout(timer); }
}
const fromItunes = async term => {
  const base = process.env.SPARKS_ITUNES_URL || 'https://itunes.apple.com/search';
  const data = await getJson(`${base}?term=${encodeURIComponent(term)}&media=music&entity=song&limit=25&country=IN`);
  return (data.results || []).filter(t => t.previewUrl).map(t => ({
    id: String(t.trackId), title: t.trackName, artist: t.artistName,
    artwork: (t.artworkUrl100 || '').replace('100x100', '300x300'), previewUrl: t.previewUrl, link: t.trackViewUrl, source: 'itunes',
  }));
};
const fromDeezer = async term => {
  const base = process.env.SPARKS_DEEZER_URL || 'https://api.deezer.com/search';
  const data = await getJson(`${base}?q=${encodeURIComponent(term)}&limit=25`);
  return (data.data || []).filter(t => t.preview).map(t => ({
    id: 'dz' + t.id, title: t.title_short || t.title, artist: t.artist?.name || '',
    artwork: t.album?.cover_medium || t.album?.cover || '', previewUrl: t.preview, link: t.link, source: 'itunes',
  }));
};
r.get('/music/search', wrap(async (req, res) => {
  const term = clean(req.query.q, 80);
  if (term.length < 2) return res.json({ tracks: [] });
  C.rateLimit('music:' + req.user.id, 60, 60000);
  const key = term.toLowerCase();
  const hit = musicCache.get(key);
  if (hit && now() - hit.t < 600000) return res.json({ tracks: hit.tracks });
  // when a test points iTunes at a fake server, do not also call the real Deezer
  const useDeezer = !process.env.SPARKS_ITUNES_URL || !!process.env.SPARKS_DEEZER_URL;
  const [a, b] = await Promise.allSettled([fromItunes(term), useDeezer ? fromDeezer(term) : Promise.resolve([])]);
  if (a.status === 'rejected' && b.status === 'rejected') fail(502, 'Music search is not reachable right now. Try again in a moment, or upload your own audio instead.');
  const A = a.status === 'fulfilled' ? a.value : [], B = b.status === 'fulfilled' ? b.value : [];
  const seen = new Set(), tracks = [];
  for (let i = 0; i < Math.max(A.length, B.length) && tracks.length < 30; i++) {
    for (const t of [A[i], B[i]]) {
      if (!t || !t.title) continue;
      const k = (t.title + '|' + t.artist).toLowerCase().replace(/[^a-z0-9|]/g, '');
      if (seen.has(k)) continue; seen.add(k); tracks.push(t);
    }
  }
  if (tracks.length) { if (musicCache.size > 300) musicCache.clear(); musicCache.set(key, { t: now(), tracks }); }
  res.json({ tracks });
}));

module.exports = r;
