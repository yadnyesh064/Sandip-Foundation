const express = require('express');
const { q } = require('../lib/db');
const C = require('../lib/core');
const V = require('../lib/validate');
const { fail, wrap, clean, now, jparse } = C;

const r = express.Router();
r.use(C.requireAuth);

function postOut(p, me) {
  const media = q.all('SELECT url, type, filter, ratio FROM post_media WHERE post_id=? ORDER BY pos', p.id)
    .map(m => ({ url: m.url, type: m.type, filter: jparse(m.filter, null), ratio: m.ratio }));
  const author = q.get('SELECT * FROM users WHERE id=?', p.user_id);
  return {
    id: p.id, caption: p.caption, location: p.location, music: jparse(p.music, null), commentsOff: !!p.comments_off,
    createdAt: p.created_at, media,
    author: { ...C.userBrief(author), hasStory: C.hasActiveStory(author.id), unseenStory: C.hasUnseenStory(author.id, me), institute: author.institute },
    likes: q.get('SELECT COUNT(*) n FROM likes WHERE post_id=?', p.id).n,
    comments: q.get('SELECT COUNT(*) n FROM comments WHERE post_id=?', p.id).n,
    liked: !!q.get('SELECT 1 x FROM likes WHERE post_id=? AND user_id=?', p.id, me),
    saved: !!q.get('SELECT 1 x FROM saves WHERE post_id=? AND user_id=?', p.id, me),
    mine: p.user_id === me,
  };
}
const visibleFilter = hidden => (hidden.length ? `AND p.user_id NOT IN (${hidden.join(',')})` : '');

function getPost(id, me) {
  const p = q.get('SELECT * FROM posts WHERE id=?', Number(id));
  if (!p || (p.user_id !== me && C.isBlocked(me, p.user_id))) fail(404, 'This post is not available.');
  return p;
}

r.post('/posts', wrap((req, res) => {
  const me = req.user.id, b = req.body || {};
  C.rateLimit('post:' + me, 40, 3600000);
  const media = Array.isArray(b.media) ? b.media.slice(0, 10) : [];
  if (!media.length) fail(400, 'Add at least one photo or video.');
  const caption = clean(b.caption, 2200);
  const music = V.music(b.music);
  const id = q.tx(() => {
    const info = q.run('INSERT INTO posts (user_id, caption, location, music, comments_off, created_at) VALUES (?,?,?,?,?,?)',
      me, caption, clean(b.location, 60) || null, music ? JSON.stringify(music) : null, b.commentsOff ? 1 : 0, now());
    const pid = Number(info.lastInsertRowid);
    media.forEach((m, i) => {
      const url = V.mediaUrl(m.url);
      const type = /\.(mp4|webm)$/.test(url) ? 'video' : 'image';
      if (!/\.(jpg|png|webp|gif|mp4|webm)$/.test(url)) fail(400, 'Posts can only contain photos and videos.');
      q.run('INSERT INTO post_media (post_id, pos, url, type, filter, ratio) VALUES (?,?,?,?,?,?)',
        pid, i, url, type, JSON.stringify(V.filter(m.filter)), V.num(m.ratio, 0.5, 2, 1));
    });
    V.tagsFrom(caption).forEach(t => q.run('INSERT OR IGNORE INTO post_tags (post_id, tag) VALUES (?,?)', pid, t));
    return pid;
  });
  // mention notifications
  for (const m of caption.matchAll(/@([a-z0-9._]{3,24})/gi)) {
    const u = q.get('SELECT id FROM users WHERE username=?', m[1]);
    if (u) C.notify(u.id, me, 'mention', 'post', id);
  }
  res.json({ post: postOut(q.get('SELECT * FROM posts WHERE id=?', id), me) });
}));

// ---------- ranking ----------
// A practical, ML-free version of "candidate generation -> ranking -> re-ranking":
//  1. candidates: the 400 newest visible posts
//  2. score: engagement (likes/comments/saves) x recency decay + affinity to the author + interest overlap
//  3. re-rank: push repeat authors down so the feed stays varied, and lift brand-new creators a little
function rankPosts(me, { includeMine, limit, offset }) {
  const hidden = C.blockedIds(me);
  const rows = q.all(`SELECT p.id, p.user_id, p.created_at, u.institute,
      (SELECT COUNT(*) FROM likes l WHERE l.post_id=p.id) likes,
      (SELECT COUNT(*) FROM comments c WHERE c.post_id=p.id) comments,
      (SELECT COUNT(*) FROM saves s WHERE s.post_id=p.id) saves,
      (SELECT COUNT(*) FROM posts p2 WHERE p2.user_id=p.user_id) author_posts
    FROM posts p JOIN users u ON u.id=p.user_id
    WHERE 1=1 ${includeMine ? '' : `AND p.user_id<>${me}`} ${visibleFilter(hidden)}
    ORDER BY p.id DESC LIMIT 400`);
  if (!rows.length) return [];
  const follows = new Set(q.all('SELECT followee_id id FROM follows WHERE follower_id=?', me).map(r => r.id));
  const matched = new Set(q.all('SELECT CASE WHEN a_id=? THEN b_id ELSE a_id END id FROM matches WHERE (a_id=? OR b_id=?) AND kind=\'match\'', me, me, me).map(r => r.id));
  // what the viewer has engaged with: authors and hashtags (saves weigh most)
  const authorAff = new Map(), tagAff = new Map();
  const bump = (m, k, w) => m.set(k, (m.get(k) || 0) + w);
  for (const [tbl, w] of [['likes', 1], ['saves', 2.5]]) {
    for (const r of q.all(`SELECT p.user_id author FROM ${tbl} x JOIN posts p ON p.id=x.post_id WHERE x.user_id=? ORDER BY x.created_at DESC LIMIT 200`, me)) bump(authorAff, r.author, w);
    for (const r of q.all(`SELECT t.tag FROM ${tbl} x JOIN post_tags t ON t.post_id=x.post_id WHERE x.user_id=? ORDER BY x.created_at DESC LIMIT 400`, me)) bump(tagAff, r.tag, w);
  }
  for (const r of q.all('SELECT p.user_id author FROM comments c JOIN posts p ON p.id=c.post_id WHERE c.user_id=? ORDER BY c.id DESC LIMIT 100', me)) bump(authorAff, r.author, 2);
  const myInst = q.get('SELECT institute FROM users WHERE id=?', me)?.institute;
  const tagsOf = new Map();
  for (const r of q.all(`SELECT post_id, tag FROM post_tags WHERE post_id IN (${rows.map(r => r.id).join(',')})`)) {
    if (!tagsOf.has(r.post_id)) tagsOf.set(r.post_id, []);
    tagsOf.get(r.post_id).push(r.tag);
  }
  const t = now();
  const scored = rows.map(r => {
    const hours = Math.max(0, (t - r.created_at) / 3600000);
    const engagement = Math.log2(2 + r.likes + r.comments * 2 + r.saves * 3);
    const recency = 1 / Math.pow(1 + hours / 12, 0.9);
    const affinity = (follows.has(r.user_id) ? 1.2 : 0) + (matched.has(r.user_id) ? 0.8 : 0)
      + Math.min(2, (authorAff.get(r.user_id) || 0) * 0.3) + (r.user_id === me ? 0.5 : 0);
    const interest = Math.min(1.5, (tagsOf.get(r.id) || []).reduce((a, tg) => a + (tagAff.get(tg) || 0) * 0.25, 0))
      + (myInst && r.institute === myInst ? 0.25 : 0);
    const fresh = r.author_posts <= 3 ? 0.3 : 0;
    return { id: r.id, user_id: r.user_id, score: (engagement + affinity + interest + fresh) * (0.35 + recency) };
  });
  // greedy re-rank with an author-repeat penalty
  const out = [], seen = new Map(), pool = scored.slice();
  const need = offset + limit;
  while (pool.length && out.length < need) {
    let bi = 0, bs = -1;
    for (let i = 0; i < pool.length; i++) {
      const s = pool[i].score * Math.pow(0.6, seen.get(pool[i].user_id) || 0);
      if (s > bs) { bs = s; bi = i; }
    }
    const [pick] = pool.splice(bi, 1);
    seen.set(pick.user_id, (seen.get(pick.user_id) || 0) + 1);
    out.push(pick);
  }
  return out.slice(offset, offset + limit).map(x => x.id);
}
const loadPosts = ids => ids.map(id => q.get('SELECT * FROM posts WHERE id=?', id)).filter(Boolean);

r.get('/feed', wrap((req, res) => {
  const me = req.user.id;
  if (req.query.tab === 'campus') {
    const offset = Math.max(0, parseInt(req.query.offset) || 0);
    const ids = rankPosts(me, { includeMine: true, limit: 10, offset });
    return res.json({ posts: loadPosts(ids).map(p => postOut(p, me)), more: ids.length === 10 });
  }
  const hidden = C.blockedIds(me);
  const before = Number(req.query.before) || 2 ** 53;
  const scope = `AND (p.user_id=${me} OR p.user_id IN (SELECT followee_id FROM follows WHERE follower_id=${me})
         OR p.user_id IN (SELECT CASE WHEN a_id=${me} THEN b_id ELSE a_id END FROM matches WHERE (a_id=${me} OR b_id=${me}) AND kind='match'))`;
  const rows = q.all(`SELECT p.* FROM posts p WHERE p.id<? ${scope} ${visibleFilter(hidden)} ORDER BY p.id DESC LIMIT 10`, before);
  res.json({ posts: rows.map(p => postOut(p, me)), more: rows.length === 10 });
}));

r.get('/explore', wrap((req, res) => {
  const me = req.user.id;
  const offset = Math.max(0, parseInt(req.query.offset) || 0);
  const ids = rankPosts(me, { includeMine: false, limit: 24, offset });
  res.json({ posts: loadPosts(ids).map(p => postOut(p, me)), more: ids.length === 24 });
}));

r.get('/tags/:tag', wrap((req, res) => {
  const me = req.user.id, hidden = C.blockedIds(me);
  const tag = String(req.params.tag).toLowerCase().replace(/[^\p{L}\p{N}_]/gu, '');
  const rows = q.all(`SELECT p.* FROM post_tags t JOIN posts p ON p.id=t.post_id WHERE t.tag=? ${visibleFilter(hidden)} ORDER BY p.id DESC LIMIT 60`, tag);
  res.json({ tag, posts: rows.map(p => postOut(p, me)) });
}));

r.get('/users/:username/posts', wrap((req, res) => {
  const me = req.user.id;
  const u = q.get('SELECT id FROM users WHERE username=?', req.params.username);
  if (!u || (u.id !== me && C.isBlocked(me, u.id))) fail(404, 'This profile is not available.');
  const rows = q.all('SELECT * FROM posts WHERE user_id=? ORDER BY id DESC LIMIT 100', u.id);
  res.json({ posts: rows.map(p => postOut(p, me)) });
}));

r.get('/saved', (req, res) => {
  const me = req.user.id, hidden = C.blockedIds(me);
  const rows = q.all('SELECT p.* FROM saves s JOIN posts p ON p.id=s.post_id WHERE s.user_id=? ORDER BY s.created_at DESC LIMIT 100', me)
    .filter(p => !hidden.includes(p.user_id));
  res.json({ posts: rows.map(p => postOut(p, me)) });
});

r.get('/posts/:id', wrap((req, res) => res.json({ post: postOut(getPost(req.params.id, req.user.id), req.user.id) })));

r.patch('/posts/:id', wrap((req, res) => {
  const p = getPost(req.params.id, req.user.id);
  if (p.user_id !== req.user.id) fail(403, 'Not your post.');
  const b = req.body || {};
  const caption = 'caption' in b ? clean(b.caption, 2200) : p.caption;
  q.run('UPDATE posts SET caption=?, comments_off=? WHERE id=?', caption, 'commentsOff' in b ? (b.commentsOff ? 1 : 0) : p.comments_off, p.id);
  q.run('DELETE FROM post_tags WHERE post_id=?', p.id);
  V.tagsFrom(caption).forEach(t => q.run('INSERT OR IGNORE INTO post_tags (post_id, tag) VALUES (?,?)', p.id, t));
  res.json({ post: postOut(q.get('SELECT * FROM posts WHERE id=?', p.id), req.user.id) });
}));

r.delete('/posts/:id', wrap((req, res) => {
  const p = getPost(req.params.id, req.user.id);
  if (p.user_id !== req.user.id) fail(403, 'Not your post.');
  q.run('DELETE FROM posts WHERE id=?', p.id);
  res.json({ ok: true });
}));

r.post('/posts/:id/like', wrap((req, res) => {
  const p = getPost(req.params.id, req.user.id);
  const ins = q.run('INSERT OR IGNORE INTO likes (post_id, user_id, created_at) VALUES (?,?,?)', p.id, req.user.id, now());
  if (ins.changes) C.notify(p.user_id, req.user.id, 'like', 'post', p.id);
  res.json({ liked: true, likes: q.get('SELECT COUNT(*) n FROM likes WHERE post_id=?', p.id).n });
}));
r.delete('/posts/:id/like', wrap((req, res) => {
  const p = getPost(req.params.id, req.user.id);
  q.run('DELETE FROM likes WHERE post_id=? AND user_id=?', p.id, req.user.id);
  res.json({ liked: false, likes: q.get('SELECT COUNT(*) n FROM likes WHERE post_id=?', p.id).n });
}));
r.get('/posts/:id/likes', wrap((req, res) => {
  const p = getPost(req.params.id, req.user.id);
  const rows = q.all('SELECT u.* FROM likes l JOIN users u ON u.id=l.user_id WHERE l.post_id=? ORDER BY l.created_at DESC LIMIT 100', p.id);
  res.json({ users: rows.map(C.userBrief) });
}));

r.post('/posts/:id/save', wrap((req, res) => {
  const p = getPost(req.params.id, req.user.id);
  q.run('INSERT OR IGNORE INTO saves (post_id, user_id, created_at) VALUES (?,?,?)', p.id, req.user.id, now());
  res.json({ saved: true });
}));
r.delete('/posts/:id/save', wrap((req, res) => {
  q.run('DELETE FROM saves WHERE post_id=? AND user_id=?', Number(req.params.id), req.user.id);
  res.json({ saved: false });
}));

// ---- comments ----
function commentOut(c, me) {
  return {
    id: c.id, postId: c.post_id, parentId: c.parent_id, body: c.body, createdAt: c.created_at,
    user: C.userBriefById(c.user_id),
    likes: q.get('SELECT COUNT(*) n FROM comment_likes WHERE comment_id=?', c.id).n,
    liked: !!q.get('SELECT 1 x FROM comment_likes WHERE comment_id=? AND user_id=?', c.id, me),
    mine: c.user_id === me,
  };
}
r.get('/posts/:id/comments', wrap((req, res) => {
  const p = getPost(req.params.id, req.user.id);
  const hidden = C.blockedIds(req.user.id);
  const rows = q.all('SELECT * FROM comments WHERE post_id=? ORDER BY id ASC LIMIT 500', p.id).filter(c => !hidden.includes(c.user_id));
  res.json({ comments: rows.map(c => commentOut(c, req.user.id)) });
}));
r.post('/posts/:id/comments', wrap((req, res) => {
  const me = req.user.id, p = getPost(req.params.id, me);
  C.rateLimit('comment:' + me, 60, 600000);
  if (p.comments_off) fail(403, 'Comments are turned off for this post.');
  const body = clean(req.body?.body, 1000);
  if (!body) fail(400, 'Write a comment first.');
  let parentId = null, parent = null;
  if (req.body.parentId) {
    parent = q.get('SELECT * FROM comments WHERE id=? AND post_id=?', Number(req.body.parentId), p.id);
    if (!parent) fail(400, 'That comment no longer exists.');
    parentId = parent.parent_id || parent.id; // threads are one level deep
  }
  const info = q.run('INSERT INTO comments (post_id, user_id, parent_id, body, created_at) VALUES (?,?,?,?,?)', p.id, me, parentId, body, now());
  const id = Number(info.lastInsertRowid);
  C.notify(p.user_id, me, 'comment', 'post', p.id, body.slice(0, 80));
  if (parent && parent.user_id !== p.user_id) C.notify(parent.user_id, me, 'reply', 'post', p.id, body.slice(0, 80));
  for (const m of body.matchAll(/@([a-z0-9._]{3,24})/gi)) {
    const u = q.get('SELECT id FROM users WHERE username=?', m[1]);
    if (u && u.id !== p.user_id) C.notify(u.id, me, 'mention', 'post', p.id, body.slice(0, 80));
  }
  res.json({ comment: commentOut(q.get('SELECT * FROM comments WHERE id=?', id), me) });
}));
r.delete('/comments/:id', wrap((req, res) => {
  const c = q.get('SELECT c.*, p.user_id post_owner FROM comments c JOIN posts p ON p.id=c.post_id WHERE c.id=?', Number(req.params.id));
  if (!c) fail(404, 'Comment not found.');
  if (c.user_id !== req.user.id && c.post_owner !== req.user.id) fail(403, 'You can only delete your own comments.');
  q.run('DELETE FROM comments WHERE id=?', c.id);
  res.json({ ok: true });
}));
r.post('/comments/:id/like', wrap((req, res) => {
  const c = q.get('SELECT * FROM comments WHERE id=?', Number(req.params.id));
  if (!c) fail(404, 'Comment not found.');
  const had = q.get('SELECT 1 x FROM comment_likes WHERE comment_id=? AND user_id=?', c.id, req.user.id);
  if (had) q.run('DELETE FROM comment_likes WHERE comment_id=? AND user_id=?', c.id, req.user.id);
  else q.run('INSERT INTO comment_likes (comment_id, user_id) VALUES (?,?)', c.id, req.user.id);
  res.json({ liked: !had, likes: q.get('SELECT COUNT(*) n FROM comment_likes WHERE comment_id=?', c.id).n });
}));

module.exports = r;
