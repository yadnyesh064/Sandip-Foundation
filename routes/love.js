// Signature features: Secret Crush (private, mutual-only reveal) and the Daily Spark question.
const express = require('express');
const { q } = require('../lib/db');
const C = require('../lib/core');
const { fail, wrap, clean, now } = C;

const r = express.Router();
r.use(C.requireAuth);

const MAX_CRUSHES = 3;
const dayNo = () => Math.floor((now() + 5.5 * 3600000) / C.DAY); // India time, so the question flips at local midnight

// ---------- Secret Crush ----------
// You pick up to 3 people. Nobody is told unless it is mutual, then you both get a match.
r.get('/crushes', (req, res) => {
  const me = req.user.id, hidden = C.blockedIds(me);
  const rows = q.all('SELECT u.* FROM crushes c JOIN users u ON u.id=c.target_id WHERE c.user_id=? ORDER BY c.created_at DESC', me);
  const admirers = q.all('SELECT user_id FROM crushes WHERE target_id=?', me).filter(x => !hidden.includes(x.user_id)).length;
  res.json({ crushes: rows.map(u => ({ ...C.userBrief(u), matched: !!C.matchBetween(me, u.id) })), admirers, max: MAX_CRUSHES });
});
r.post('/crushes/:username', wrap((req, res) => {
  const me = req.user, t = q.get('SELECT * FROM users WHERE username=?', req.params.username);
  if (!t || t.id === me.id || C.isBlocked(me.id, t.id)) fail(404, 'This person is not available.');
  if (q.get('SELECT 1 x FROM crushes WHERE user_id=? AND target_id=?', me.id, t.id)) return res.json({ ok: true, matched: false });
  if (q.get('SELECT COUNT(*) n FROM crushes WHERE user_id=?', me.id).n >= MAX_CRUSHES) fail(400, `You can keep ${MAX_CRUSHES} secret crushes at a time. Remove one to add someone new.`);
  let matched = null;
  q.tx(() => {
    q.run('INSERT INTO crushes (user_id, target_id, created_at) VALUES (?,?,?)', me.id, t.id, now());
    if (q.get('SELECT 1 x FROM crushes WHERE user_id=? AND target_id=?', t.id, me.id)) matched = C.makeMatch(me.id, t.id).match;
  });
  // the other person only learns that *someone* has a crush on them, never who
  if (!matched) C.notify(t.id, null, 'secret_admirer', 'user', t.id);
  res.json({ ok: true, matched: !!matched, matchId: matched?.id || null });
}));
r.delete('/crushes/:username', wrap((req, res) => {
  const t = q.get('SELECT id FROM users WHERE username=?', req.params.username);
  if (t) q.run('DELETE FROM crushes WHERE user_id=? AND target_id=?', req.user.id, t.id);
  res.json({ ok: true });
}));

// ---------- Daily Spark ----------
function question(day) { const l = C.config.dailyQuestions || []; return l.length ? l[day % l.length] : 'What made you smile today?'; }
r.get('/daily', (req, res) => {
  const me = req.user.id, day = dayNo(), hidden = C.blockedIds(me);
  const mine = q.get('SELECT answer FROM daily_answers WHERE day=? AND user_id=?', day, me);
  const total = q.get('SELECT COUNT(*) n FROM daily_answers WHERE day=?', day).n;
  let answers = [];
  if (mine) {
    answers = q.all(`SELECT a.answer, a.created_at, u.* FROM daily_answers a JOIN users u ON u.id=a.user_id
      WHERE a.day=? AND a.user_id<>? ORDER BY a.created_at DESC LIMIT 60`, day, me)
      .filter(u => !hidden.includes(u.id))
      .map(u => ({ answer: u.answer, at: u.created_at, user: { ...C.userBrief(u), age: C.ageFromDob(u.dob), compat: C.compat(req.user, u) }, matchId: C.matchBetween(me, u.id)?.id || null }));
  }
  res.json({ question: question(day), day, mine: mine?.answer || null, total, answers });
});
r.post('/daily', wrap((req, res) => {
  const me = req.user.id, day = dayNo(), a = clean(req.body?.answer, 140);
  if (a.length < 2) fail(400, 'Write a short answer first.');
  C.rateLimit('daily:' + me, 20, 3600000);
  q.run('INSERT OR REPLACE INTO daily_answers (day, user_id, answer, created_at) VALUES (?,?,?,?)', day, me, a, now());
  res.json({ ok: true });
}));

module.exports = r;
