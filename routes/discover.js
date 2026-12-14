const express = require('express');
const { q } = require('../lib/db');
const C = require('../lib/core');
const { fail, wrap, now, jparse } = C;

const r = express.Router();
r.use(C.requireAuth);

function candidateCard(u, me, extra = {}) {
  const mine = jparse(me.interests, []);
  const theirs = jparse(u.interests, []);
  return {
    ...C.userBrief(u), age: C.ageFromDob(u.dob), gender: u.gender, institute: u.institute, dept: u.dept, year: u.year,
    bio: u.bio, interests: theirs, shared: theirs.filter(i => mine.includes(i)), prompts: jparse(u.prompts, []),
    photos: [u.avatar, ...jparse(u.photos, [])].filter(Boolean), anthem: jparse(u.anthem, null), spot: u.spot,
    boosted: u.boost_until > now(), compat: C.compat(me, u), ...extra,
  };
}

r.get('/discover', wrap((req, res) => {
  const me = req.user;
  if (!me.onboarded) fail(403, 'Finish your dating profile to see people.');
  const minAge = Math.max(18, parseInt(req.query.minAge) || 18), maxAge = Math.min(100, parseInt(req.query.maxAge) || 100);
  const institute = String(req.query.institute || ''), year = String(req.query.year || '');
  const wantInterest = String(req.query.interest || '');
  const hidden = C.blockedIds(me.id);

  let rows = q.all(`SELECT * FROM users u WHERE u.onboarded=1 AND u.discoverable=1 AND u.id<>?
      AND NOT EXISTS (SELECT 1 FROM swipes s WHERE s.from_id=? AND s.to_id=u.id)
      AND (? = 'everyone' OR u.gender = ?)
      AND (u.interested_in = 'everyone' OR u.interested_in = ?)`,
    me.id, me.id, me.interested_in, me.interested_in, me.gender)
    .filter(u => !hidden.includes(u.id))
    .filter(u => { const a = C.ageFromDob(u.dob); return a >= minAge && a <= maxAge; })
    .filter(u => !institute || u.institute === institute)
    .filter(u => !year || u.year === year)
    .filter(u => !wantInterest || jparse(u.interests, []).includes(wantInterest));

  const likedMe = new Set(q.all(`SELECT from_id FROM swipes WHERE to_id=? AND kind IN ('like','super')`, me.id).map(x => x.from_id));
  const mine = jparse(me.interests, []);
  const scored = rows.map(u => {
    let s = Math.random() * 2;
    if (u.boost_until > now()) s += 10;
    if (likedMe.has(u.id)) s += 6;
    s += jparse(u.interests, []).filter(i => mine.includes(i)).length * 1.2;
    if (u.institute === me.institute) s += 1.5;
    if (u.last_seen && now() - u.last_seen < 86400000) s += 1;
    return { u, s };
  }).sort((a, b) => b.s - a.s).slice(0, 25);

  res.json({ cards: scored.map(({ u }) => candidateCard(u, me, { likedYou: likedMe.has(u.id) })) });
}));

r.post('/swipe', wrap((req, res) => {
  const me = req.user;
  const toId = Number(req.body?.toId), kind = req.body?.kind;
  if (!['like', 'pass', 'super'].includes(kind)) fail(400, 'Unknown action.');
  const target = q.get('SELECT * FROM users WHERE id=?', toId);
  if (!target || target.id === me.id || C.isBlocked(me.id, target.id)) fail(404, 'This person is not available.');
  if (kind === 'super') {
    const used = q.get(`SELECT COUNT(*) n FROM swipes WHERE from_id=? AND kind='super' AND created_at>?`, me.id, now() - C.DAY).n;
    if (used >= 3) fail(429, 'You have used all 3 Sparks for today. They refill in 24 hours.');
  }
  let matched = null;
  q.tx(() => {
    q.run('INSERT OR REPLACE INTO swipes (from_id, to_id, kind, created_at) VALUES (?,?,?,?)', me.id, toId, kind, now());
    if (kind === 'pass') return;
    const back = q.get(`SELECT kind FROM swipes WHERE from_id=? AND to_id=? AND kind IN ('like','super')`, toId, me.id);
    if (back) {
      const [a, b] = C.pair(me.id, toId);
      const ins = q.run('INSERT OR IGNORE INTO matches (a_id, b_id, created_at) VALUES (?,?,?)', a, b, now());
      matched = C.matchBetween(me.id, toId);
      if (ins.changes) {
        C.notify(toId, me.id, 'match', 'match', matched.id);
        C.notify(me.id, toId, 'match', 'match', matched.id);
        C.push(toId, 'match', { matchId: matched.id, user: C.userBriefById(me.id) });
      }
    } else {
      C.notify(toId, me.id, kind === 'super' ? 'spark' : 'crush', 'user', me.id);
    }
  });
  res.json({ matched: !!matched, matchId: matched?.id || null, user: matched ? C.userBriefById(toId) : null });
}));

r.get('/likes-you', (req, res) => {
  const me = req.user, hidden = C.blockedIds(me.id);
  const rows = q.all(`SELECT u.*, s.kind sk FROM swipes s JOIN users u ON u.id=s.from_id
    WHERE s.to_id=? AND s.kind IN ('like','super')
    AND NOT EXISTS (SELECT 1 FROM swipes b WHERE b.from_id=? AND b.to_id=s.from_id)
    ORDER BY s.created_at DESC LIMIT 50`, me.id, me.id).filter(u => !hidden.includes(u.id));
  res.json({ users: rows.map(u => ({ ...C.userBrief(u), age: C.ageFromDob(u.dob), spark: u.sk === 'super' })) });
});

r.post('/boost', wrap((req, res) => {
  const me = req.user;
  if (me.boost_until > now()) fail(400, 'Your boost is already running.');
  if (me.boost_until && now() - me.boost_until < 6 * 3600000) fail(429, 'You can boost once every 6 hours.');
  const until = now() + 30 * 60000;
  q.run('UPDATE users SET boost_until=? WHERE id=?', until, me.id);
  res.json({ boostUntil: until });
}));

module.exports = r;
