// Shared helpers: hashing, sessions, serializers, realtime channel.
const crypto = require('crypto');
const { q } = require('./db');
const config = require('../config.json');
// Deployment overrides, so hosts can configure the app without editing files.
if (process.env.SPARKS_ALLOWED_DOMAINS) config.allowedEmailDomains = process.env.SPARKS_ALLOWED_DOMAINS.split(',').map(d => d.trim().toLowerCase()).filter(Boolean);
if (process.env.SPARKS_APP_NAME) config.appName = process.env.SPARKS_APP_NAME;
if (process.env.SPARKS_CAMPUS) config.campus = process.env.SPARKS_CAMPUS;

const now = () => Date.now();
const DAY = 86400000;

const jparse = (s, fallback) => { try { return s ? JSON.parse(s) : fallback; } catch { return fallback; } };
const clean = (s, max = 500) => String(s ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, max);

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const fail = (status, message) => { throw new HttpError(status, message); };

// ---------- passwords ----------
function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(pw, salt, 64);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}
function checkPassword(pw, stored) {
  const [alg, saltHex, hashHex] = String(stored).split('$');
  if (alg !== 'scrypt') return false;
  const expected = Buffer.from(hashHex, 'hex');
  const got = crypto.scryptSync(pw, Buffer.from(saltHex, 'hex'), expected.length);
  return crypto.timingSafeEqual(expected, got);
}

// ---------- sessions ----------
const SESSION_DAYS = 60;
function createSession(userId, ua) {
  const token = crypto.randomBytes(32).toString('hex');
  q.run('INSERT INTO sessions (token, user_id, created_at, expires_at, ua) VALUES (?,?,?,?,?)',
    hashToken(token), userId, now(), now() + SESSION_DAYS * DAY, String(ua || '').slice(0, 200));
  return token;
}
const hashToken = t => crypto.createHash('sha256').update(t).digest('hex');
function parseCookies(header) {
  const out = {};
  String(header || '').split(';').forEach(p => {
    const i = p.indexOf('=');
    if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  });
  return out;
}
function setSessionCookie(res, token, req) {
  const https = req ? (req.secure || req.headers['x-forwarded-proto'] === 'https') : process.env.SPARKS_HTTPS === '1';
  const secure = https ? '; Secure' : '';
  res.setHeader('Set-Cookie', `sid=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${secure}`);
}
function clearSessionCookie(res) {
  res.setHeader('Set-Cookie', 'sid=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0');
}
function userFromRequest(req) {
  const token = parseCookies(req.headers.cookie).sid;
  if (!token) return null;
  const row = q.get(`SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
                     WHERE s.token = ? AND s.expires_at > ?`, hashToken(token), now());
  return row && !row.banned ? { user: row, token } : null;
}
const isAdmin = u => !!u && String(process.env.SPARKS_ADMINS || '').toLowerCase().split(',').map(x => x.trim()).filter(Boolean)
  .some(x => x === String(u.username).toLowerCase() || x === String(u.email).toLowerCase());
function requireAdmin(req, res, next) {
  if (!isAdmin(req.user)) return res.status(403).json({ error: 'Admins only.' });
  next();
}

// middleware
function requireAuth(req, res, next) {
  const s = userFromRequest(req);
  if (!s) return res.status(401).json({ error: 'Please log in to continue.' });
  req.user = s.user; req.token = s.token;
  // When email verification is on, unverified accounts can look around but not post, swipe, chat or follow.
  if (require('./mail').enabled() && !s.user.email_verified && !['GET', 'HEAD', 'OPTIONS'].includes(req.method)
      && !/^\/api\/(auth\/|me\b|upload)/.test(req.originalUrl)) {
    return res.status(403).json({ error: 'Verify your email to do this.', code: 'unverified' });
  }
  if (!s.user.last_seen || now() - s.user.last_seen > 60000) q.run('UPDATE users SET last_seen = ? WHERE id = ?', now(), s.user.id);
  next();
}
// Defends against cross-site form posts: custom header cannot be sent cross-origin without CORS.
function csrfGuard(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.headers['x-sparks'] !== '1') return res.status(403).json({ error: 'Blocked request.' });
  next();
}
// tiny async-safe route wrapper
const wrap = fn => (req, res, next) => {
  try { const r = fn(req, res, next); if (r && r.catch) r.catch(next); } catch (e) { next(e); }
};

// ---------- rate limiting ----------
const buckets = new Map();
function rateLimit(key, max, windowMs) {
  const t = now();
  const b = buckets.get(key) || { n: 0, reset: t + windowMs };
  if (t > b.reset) { b.n = 0; b.reset = t + windowMs; }
  b.n++; buckets.set(key, b);
  if (b.n > max) fail(429, 'Too many attempts. Please wait a few minutes and try again.');
}
setInterval(() => { const t = now(); for (const [k, b] of buckets) if (t > b.reset) buckets.delete(k); }, 60000).unref();

// ---------- people & relationships ----------
function ageFromDob(dob) {
  const d = new Date(dob); if (isNaN(d)) return null;
  const t = new Date(); let a = t.getFullYear() - d.getFullYear();
  const m = t.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && t.getDate() < d.getDate())) a--;
  return a;
}
const isBlocked = (a, b) => !!q.get('SELECT 1 x FROM blocks WHERE (blocker_id=? AND blocked_id=?) OR (blocker_id=? AND blocked_id=?)', a, b, b, a);
const blockedIds = uid => q.all('SELECT blocked_id id FROM blocks WHERE blocker_id=? UNION SELECT blocker_id FROM blocks WHERE blocked_id=?', uid, uid).map(r => r.id);
const isOnline = id => (sseClients.get(id)?.size || 0) > 0;

// brief card used in lists, comments, likes
function userBrief(u) {
  return { id: u.id, username: u.username, name: u.name, avatar: u.avatar || null };
}
function userBriefById(id) {
  const u = q.get('SELECT id, username, name, avatar FROM users WHERE id=?', id);
  return u ? userBrief(u) : { id: 0, username: 'deleted', name: 'Deleted user', avatar: null };
}
function hasActiveStory(userId) {
  return !!q.get('SELECT 1 x FROM stories WHERE user_id=? AND expires_at>? LIMIT 1', userId, now());
}
function hasUnseenStory(userId, viewerId) {
  return !!q.get(`SELECT 1 x FROM stories s WHERE s.user_id=? AND s.expires_at>?
    AND NOT EXISTS (SELECT 1 FROM story_views v WHERE v.story_id=s.id AND v.viewer_id=?) LIMIT 1`, userId, now(), viewerId);
}

// full profile as seen by `viewerId`
function userProfile(u, viewerId) {
  const counts = q.get(`SELECT
      (SELECT COUNT(*) FROM posts WHERE user_id=?) posts,
      (SELECT COUNT(*) FROM follows WHERE followee_id=?) followers,
      (SELECT COUNT(*) FROM follows WHERE follower_id=?) following`, u.id, u.id, u.id);
  const own = viewerId === u.id;
  return {
    ...userBrief(u),
    age: ageFromDob(u.dob),
    gender: u.gender, institute: u.institute, dept: u.dept, year: u.year, spot: u.spot,
    bio: u.bio, interests: jparse(u.interests, []), prompts: jparse(u.prompts, []),
    photos: jparse(u.photos, []), anthem: jparse(u.anthem, null),
    counts,
    online: isOnline(u.id),
    lastSeen: u.last_seen,
    joinedAt: u.created_at,
    hasStory: hasActiveStory(u.id),
    unseenStory: viewerId ? hasUnseenStory(u.id, viewerId) : false,
    following: viewerId && !own ? !!q.get('SELECT 1 x FROM follows WHERE follower_id=? AND followee_id=?', viewerId, u.id) : false,
    followsYou: viewerId && !own ? !!q.get('SELECT 1 x FROM follows WHERE follower_id=? AND followee_id=?', u.id, viewerId) : false,
    matched: viewerId && !own ? !!matchBetween(viewerId, u.id) : false,
    matchId: viewerId && !own ? (matchBetween(viewerId, u.id)?.id || null) : null,
    chatId: viewerId && !own ? (chatBetween(viewerId, u.id)?.id || null) : null,
    dmOpen: u.dm_open !== 0,
    ...(own ? { email: u.email, emailVerified: !!u.email_verified || !require('./mail').enabled(), isAdmin: isAdmin(u), dob: u.dob, interestedIn: u.interested_in, discoverable: !!u.discoverable, dmOpen: u.dm_open !== 0, onboarded: !!u.onboarded, boostUntil: u.boost_until } : {}),
  };
}
const pair = (a, b) => (a < b ? [a, b] : [b, a]);
const matchBetween = (a, b) => { const [x, y] = pair(a, b); return q.get("SELECT * FROM matches WHERE a_id=? AND b_id=? AND kind='match'", x, y); };
// any conversation between two people: a real match or an open chat
const chatBetween = (a, b) => { const [x, y] = pair(a, b); return q.get('SELECT * FROM matches WHERE a_id=? AND b_id=?', x, y); };
// turns an open chat into a match (or creates the match); true when they were not matched before
function ensureMatch(a, b) {
  const up = q.run("UPDATE matches SET kind='match' WHERE a_id=? AND b_id=? AND kind='chat'", a, b);
  const ins = q.run('INSERT OR IGNORE INTO matches (a_id, b_id, created_at) VALUES (?,?,?)', a, b, now());
  return !!(up.changes || ins.changes);
}

// ---------- realtime (Server-Sent Events) ----------
const sseClients = new Map(); // userId -> Set(res)
function addClient(userId, res) {
  if (!sseClients.has(userId)) sseClients.set(userId, new Set());
  sseClients.get(userId).add(res);
}
function removeClient(userId, res) {
  const set = sseClients.get(userId); if (!set) return;
  set.delete(res); if (!set.size) sseClients.delete(userId);
}
function push(userId, event, data) {
  const set = sseClients.get(userId); if (!set) return;
  const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of set) res.write(msg);
}

// ---------- notifications ----------
function notify(userId, actorId, type, refType, refId, text) {
  if (userId === actorId) return;
  // collapse repeated likes on the same target
  if (type === 'secret_admirer') {
    if (q.get('SELECT 1 x FROM notifications WHERE user_id=? AND type=? AND created_at>?', userId, type, now() - DAY)) return;
  }
  if (type === 'like' || type === 'story_like') {
    const dup = q.get('SELECT id FROM notifications WHERE user_id=? AND actor_id=? AND type=? AND ref_id=?', userId, actorId, type, refId);
    if (dup) return;
  }
  const r = q.run('INSERT INTO notifications (user_id, actor_id, type, ref_type, ref_id, text, created_at) VALUES (?,?,?,?,?,?,?)',
    userId, actorId, type, refType || null, refId || null, text || null, now());
  push(userId, 'notification', { id: Number(r.lastInsertRowid), type, actor: actorId ? userBriefById(actorId) : null, text, refType, refId, createdAt: now() });
}

// 0-99 "campus match" score from shared interests and campus overlap
function compat(a, b) {
  const ai = jparse(a.interests, []), bi = jparse(b.interests, []);
  const shared = ai.filter(i => bi.includes(i)).length;
  let s = 38 + Math.min(5, shared) * 9;
  if (a.institute && a.institute === b.institute) s += 5;
  if (a.dept && a.dept === b.dept) s += 4;
  if (a.year && a.year === b.year) s += 3;
  if (a.spot && a.spot === b.spot) s += 4;
  return Math.min(98, s);
}
// create (or find) the match between two people; returns { match, created }
function makeMatch(aId, bId) {
  const [a, b] = pair(aId, bId);
  const created = ensureMatch(a, b);
  const match = matchBetween(aId, bId);
  if (created) {
    notify(bId, aId, 'match', 'match', match.id); notify(aId, bId, 'match', 'match', match.id);
    push(bId, 'match', { matchId: match.id, user: userBriefById(aId) });
  }
  return { match, created };
}

module.exports = {
  isAdmin, requireAdmin, compat, makeMatch, config, now, DAY, jparse, clean, HttpError, fail, hashPassword, checkPassword, createSession, setSessionCookie,
  clearSessionCookie, userFromRequest, requireAuth, csrfGuard, wrap, rateLimit, ageFromDob, isBlocked, blockedIds,
  isOnline, userBrief, userBriefById, userProfile, hasActiveStory, hasUnseenStory, matchBetween, chatBetween, ensureMatch, pair,
  sseClients, addClient, removeClient, push, notify, parseCookies, hashToken,
};
