const express = require('express');
const { q } = require('../lib/db');
const C = require('../lib/core');
const V = require('../lib/validate');
const { fail, wrap, clean, now, jparse } = C;

const r = express.Router();
r.use(C.requireAuth);

function myMatch(id, me) {
  const m = q.get('SELECT * FROM matches WHERE id=? AND (a_id=? OR b_id=?)', id, me, me);
  if (!m) fail(404, 'This conversation does not exist.');
  return m;
}
const otherId = (m, me) => (m.a_id === me ? m.b_id : m.a_id);

function messageOut(m) {
  const reactions = q.all('SELECT user_id, emoji FROM message_reactions WHERE message_id=?', m.id);
  return {
    id: m.id, matchId: m.match_id, senderId: m.sender_id, kind: m.kind,
    body: m.deleted ? '' : m.body, media: m.deleted ? null : m.media, ref: m.deleted ? null : jparse(m.ref, null),
    createdAt: m.created_at, readAt: m.read_at, deleted: !!m.deleted, reactions,
  };
}

r.get('/matches', (req, res) => {
  const me = req.user.id, hidden = C.blockedIds(me);
  const rows = q.all('SELECT * FROM matches WHERE a_id=? OR b_id=? ORDER BY COALESCE(last_message_at, created_at) DESC', me, me);
  const out = rows.filter(m => !hidden.includes(otherId(m, me))).map(m => {
    const oid = otherId(m, me);
    const u = q.get('SELECT * FROM users WHERE id=?', oid);
    const last = q.get('SELECT * FROM messages WHERE match_id=? ORDER BY id DESC LIMIT 1', m.id);
    const unread = q.get('SELECT COUNT(*) n FROM messages WHERE match_id=? AND sender_id<>? AND read_at IS NULL AND deleted=0', m.id, me).n;
    const theirsOnly = m.kind === 'chat' && m.started_by !== me && !q.get('SELECT 1 x FROM messages WHERE match_id=? AND sender_id=?', m.id, me);
    return {
      id: m.id, createdAt: m.created_at, unread, isMatch: m.kind !== 'chat', request: theirsOnly,
      user: { ...C.userBrief(u), online: C.isOnline(oid), lastSeen: u.last_seen, hasStory: C.hasActiveStory(oid), unseenStory: C.hasUnseenStory(oid, me) },
      last: last ? { kind: last.kind, body: last.deleted ? '' : last.body, senderId: last.sender_id, createdAt: last.created_at, deleted: !!last.deleted } : null,
    };
  });
  res.json({ matches: out });
});

r.get('/matches/:id', wrap((req, res) => {
  const m = myMatch(Number(req.params.id), req.user.id);
  const oid = otherId(m, req.user.id);
  if (C.isBlocked(req.user.id, oid)) fail(404, 'This conversation does not exist.');
  res.json({ match: { id: m.id, isMatch: m.kind !== 'chat', user: C.userProfile(q.get('SELECT * FROM users WHERE id=?', oid), req.user.id) } });
}));

r.get('/matches/:id/messages', wrap((req, res) => {
  const m = myMatch(Number(req.params.id), req.user.id);
  const before = Number(req.query.before) || 2 ** 53;
  const rows = q.all('SELECT * FROM messages WHERE match_id=? AND id<? ORDER BY id DESC LIMIT 40', m.id, before).reverse();
  res.json({ messages: rows.map(messageOut), more: rows.length === 40 });
}));

r.post('/matches/:id/messages', wrap((req, res) => {
  const me = req.user.id;
  const m = myMatch(Number(req.params.id), me);
  const oid = otherId(m, me);
  if (C.isBlocked(me, oid)) fail(403, "You can't message this person.");
  C.rateLimit('msg:' + me, 120, 60000);
  const kind = ['text', 'image', 'gif', 'voice', 'story_reply', 'post_share'].includes(req.body?.kind) ? req.body.kind : 'text';
  let body = clean(req.body?.body, 2000), media = null, ref = null;
  if (kind === 'image') media = V.mediaUrl(req.body.media);
  if (kind === 'gif') { media = V.gifUrl(req.body.media); body = clean(req.body?.body, 80); }
  if (m.kind === 'chat') { // not matched: a few messages, then wait for a reply
    const theirs = q.get('SELECT 1 x FROM messages WHERE match_id=? AND sender_id=?', m.id, oid);
    const mine = q.get('SELECT COUNT(*) n FROM messages WHERE match_id=? AND sender_id=?', m.id, me).n;
    if (!theirs && mine >= 3) fail(429, 'Wait for them to reply before sending more messages.');
  }
  if (kind === 'voice') {
    media = V.mediaUrl(req.body.media);
    if (!/\.(webm|mp4|m4a|ogg|mp3|wav)$/.test(media)) fail(400, 'Invalid voice note.');
    body = String(Math.round(V.num(req.body.seconds, 1, 120, 1)));
  }
  if (kind === 'story_reply') {
    const s = q.get('SELECT * FROM stories WHERE id=? AND expires_at>?', Number(req.body.storyId), now());
    if (!s || s.user_id !== oid) fail(400, 'That story is no longer available.');
    ref = JSON.stringify({ storyId: s.id, url: s.url, type: s.type, filter: V.jparse(s.filter, null) });
  }
  if (kind === 'post_share') {
    const p = q.get(`SELECT p.id, p.user_id, (SELECT url FROM post_media WHERE post_id=p.id ORDER BY pos LIMIT 1) url,
      (SELECT type FROM post_media WHERE post_id=p.id ORDER BY pos LIMIT 1) type FROM posts p WHERE p.id=?`, Number(req.body.postId));
    if (!p) fail(400, 'That post no longer exists.');
    ref = JSON.stringify({ postId: p.id, url: p.url, type: p.type, author: C.userBriefById(p.user_id).username });
  }
  if (kind === 'text' && !body) fail(400, 'Write a message first.');
  if (kind === 'story_reply' && !body) fail(400, 'Write a reply first.');
  const info = q.run('INSERT INTO messages (match_id, sender_id, kind, body, media, ref, created_at) VALUES (?,?,?,?,?,?,?)', m.id, me, kind, body, media, ref, now());
  q.run('UPDATE matches SET last_message_at=? WHERE id=?', now(), m.id);
  const msg = messageOut(q.get('SELECT * FROM messages WHERE id=?', Number(info.lastInsertRowid)));
  C.push(oid, 'message', { message: msg, from: C.userBriefById(me) });
  C.push(me, 'message_sync', { message: msg }); // other tabs of the sender
  res.json({ message: msg });
}));

// start (or open) a conversation with anyone who allows it
r.post('/chats/with/:username', wrap((req, res) => {
  const me = req.user.id;
  const u = q.get('SELECT * FROM users WHERE username=? COLLATE NOCASE', String(req.params.username));
  if (!u || u.banned || C.isBlocked(me, u.id)) fail(404, 'That person was not found.');
  if (u.id === me) fail(400, "You can't message yourself.");
  const existing = C.chatBetween(me, u.id);
  if (existing) return res.json({ matchId: existing.id });
  if (u.dm_open === 0) fail(403, `${u.name.split(' ')[0]} only takes messages from matches.`);
  C.rateLimit('newchat:' + me, 25, 86400000);
  const [a, b] = C.pair(me, u.id);
  const info = q.run("INSERT INTO matches (a_id, b_id, created_at, kind, started_by) VALUES (?,?,?,'chat',?)", a, b, now(), me);
  res.json({ matchId: Number(info.lastInsertRowid) });
}));

r.get('/gifs/search', wrap(async (req, res) => {
  const key = process.env.SPARKS_GIPHY_KEY;
  if (!key) fail(503, 'GIF search is not set up. You can still send a GIF from your phone.');
  C.rateLimit('gif:' + req.user.id, 60, 60000);
  const term = clean(req.query.q, 60);
  const base = process.env.SPARKS_GIPHY_URL || 'https://api.giphy.com/v1/gifs';
  const url = `${base}/${term ? 'search' : 'trending'}?api_key=${encodeURIComponent(key)}&limit=24&rating=pg-13${term ? '&q=' + encodeURIComponent(term) : ''}`;
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 6000);
  let data; try { const rs = await fetch(url, { signal: ctl.signal }); if (!rs.ok) throw new Error('status ' + rs.status); data = await rs.json(); }
  catch { fail(502, 'GIF search is not available right now.'); } finally { clearTimeout(t); }
  const gifs = (data.data || []).map(g => ({ id: g.id, title: clean(g.title, 60), url: g.images?.fixed_height?.url, preview: g.images?.fixed_height_small?.url || g.images?.fixed_height?.url }))
    .filter(g => { try { V.gifUrl(g.url); return true; } catch { return false; } });
  res.json({ gifs });
}));

r.post('/matches/:id/read', wrap((req, res) => {
  const me = req.user.id;
  const m = myMatch(Number(req.params.id), me);
  const t = now();
  const r1 = q.run('UPDATE messages SET read_at=? WHERE match_id=? AND sender_id<>? AND read_at IS NULL', t, m.id, me);
  if (r1.changes) C.push(otherId(m, me), 'read', { matchId: m.id, at: t });
  res.json({ ok: true });
}));

r.post('/matches/:id/typing', wrap((req, res) => {
  const m = myMatch(Number(req.params.id), req.user.id);
  C.push(otherId(m, req.user.id), 'typing', { matchId: m.id });
  res.json({ ok: true });
}));

r.post('/messages/:id/react', wrap((req, res) => {
  const me = req.user.id;
  const msg = q.get('SELECT * FROM messages WHERE id=?', Number(req.params.id));
  if (!msg) fail(404, 'Message not found.');
  const m = myMatch(msg.match_id, me);
  const emoji = clean(req.body?.emoji, 8);
  if (!emoji) q.run('DELETE FROM message_reactions WHERE message_id=? AND user_id=?', msg.id, me);
  else q.run('INSERT OR REPLACE INTO message_reactions (message_id, user_id, emoji) VALUES (?,?,?)', msg.id, me, emoji);
  const out = messageOut(msg);
  C.push(otherId(m, me), 'message_update', { message: out });
  res.json({ message: out });
}));

r.delete('/messages/:id', wrap((req, res) => {
  const me = req.user.id;
  const msg = q.get('SELECT * FROM messages WHERE id=? AND sender_id=?', Number(req.params.id), me);
  if (!msg) fail(404, 'Message not found.');
  const m = myMatch(msg.match_id, me);
  q.run('UPDATE messages SET deleted=1, body=?, media=NULL, ref=NULL WHERE id=?', '', msg.id);
  const out = messageOut(q.get('SELECT * FROM messages WHERE id=?', msg.id));
  C.push(otherId(m, me), 'message_update', { message: out });
  res.json({ message: out });
}));

r.delete('/matches/:id', wrap((req, res) => {
  const m = myMatch(Number(req.params.id), req.user.id);
  q.run('DELETE FROM matches WHERE id=?', m.id);
  C.push(otherId(m, req.user.id), 'unmatch', { matchId: m.id });
  res.json({ ok: true });
}));

// realtime stream
r.get('/stream', (req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.write('retry: 3000\n\n');
  const me = req.user.id;
  C.addClient(me, res);
  const ping = setInterval(() => res.write(': ping\n\n'), 25000);
  req.on('close', () => { clearInterval(ping); C.removeClient(me, res); });
});

module.exports = r;
