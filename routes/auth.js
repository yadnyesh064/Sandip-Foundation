const express = require('express');
const { q } = require('../lib/db');
const C = require('../lib/core');
const V = require('../lib/validate');
const { config, fail, wrap, clean, now } = C;

const mail = require('../lib/mail');
const crypto = require('crypto');
const r = express.Router();

r.get('/config', (req, res) => {
  const { appName, campus, institutes, years, spots, interests, prompts, minAge } = config;
  res.json({ appName, campus, institutes, years, spots, interests, prompts, minAge, emailVerification: mail.enabled(), gifSearch: !!process.env.SPARKS_GIPHY_KEY });
});

function checkEmail(email) {
  email = String(email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 120) fail(400, 'Enter a valid email address.');
  const allowed = config.allowedEmailDomains || [];
  if (allowed.length && !allowed.includes(email.split('@')[1])) fail(400, `Sign up with your campus email (${allowed.map(d => '@' + d).join(', ')}).`);
  return email;
}

r.post('/auth/signup', wrap((req, res) => {
  C.rateLimit('signup:' + req.ip, 10, 3600000);
  const b = req.body || {};
  const name = clean(b.name, 60);
  if (name.length < 2) fail(400, 'Enter your name.');
  const username = V.username(b.username);
  const email = checkEmail(b.email);
  const password = String(b.password || '');
  if (password.length < 8) fail(400, 'Use a password with at least 8 characters.');
  const dob = String(b.dob || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob)) fail(400, 'Enter your date of birth.');
  const age = C.ageFromDob(dob);
  if (age === null || age > 100) fail(400, 'Enter a valid date of birth.');
  if (age < config.minAge) fail(400, `You must be at least ${config.minAge} to join.`);
  if (q.get('SELECT 1 x FROM users WHERE username = ?', username)) fail(409, 'That username is taken.');
  if (q.get('SELECT 1 x FROM users WHERE email = ?', email)) fail(409, 'An account with this email already exists.');
  const info = q.run('INSERT INTO users (username, email, pass_hash, name, dob, created_at, last_seen) VALUES (?,?,?,?,?,?,?)',
    username, email, C.hashPassword(password), name, dob, now(), now());
  const id = Number(info.lastInsertRowid);
  C.setSessionCookie(res, C.createSession(id, req.headers['user-agent']), req);
  if (mail.enabled()) sendCode(q.get('SELECT * FROM users WHERE id=?', id)).catch(e => console.error('Could not send verification email:', e.message));
  res.json({ user: C.userProfile(q.get('SELECT * FROM users WHERE id=?', id), id) });
}));

const hashCode = c => crypto.createHash('sha256').update(c).digest('hex');
async function sendCode(u) {
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  q.run('INSERT OR REPLACE INTO email_codes (user_id, code_hash, expires_at, attempts, sent_at) VALUES (?,?,?,0,?)', u.id, hashCode(code), now() + 600000, now());
  await mail.sendCode(u.email, u.name.split(' ')[0], code, config.appName);
}
r.post('/auth/verify/send', C.requireAuth, wrap(async (req, res) => {
  const u = req.user;
  if (!mail.enabled() || u.email_verified) return res.json({ ok: true, verified: true });
  C.rateLimit('vsend:' + u.id, 6, 3600000);
  const last = q.get('SELECT sent_at FROM email_codes WHERE user_id=?', u.id);
  if (last && now() - last.sent_at < 45000) fail(429, `Wait ${Math.ceil((45000 - (now() - last.sent_at)) / 1000)} seconds before asking for another code.`);
  try { await sendCode(u); } catch (e) { console.error('Mail error:', e.message); fail(502, 'We could not send the email. Check the address or try again in a minute.'); }
  res.json({ ok: true, sentTo: u.email });
}));
r.post('/auth/verify', C.requireAuth, wrap((req, res) => {
  const u = req.user, code = String(req.body?.code || '').replace(/\D/g, '');
  if (u.email_verified) return res.json({ ok: true });
  C.rateLimit('vcheck:' + u.id, 20, 3600000);
  const row = q.get('SELECT * FROM email_codes WHERE user_id=?', u.id);
  if (!row || row.expires_at < now()) fail(400, 'That code has expired. Ask for a new one.');
  if (row.attempts >= 5) fail(429, 'Too many wrong tries. Ask for a new code.');
  if (row.code_hash !== hashCode(code)) { q.run('UPDATE email_codes SET attempts=attempts+1 WHERE user_id=?', u.id); fail(400, 'That code is not right.'); }
  q.run('UPDATE users SET email_verified=1 WHERE id=?', u.id); q.run('DELETE FROM email_codes WHERE user_id=?', u.id);
  res.json({ ok: true });
}));

r.post('/auth/forgot', wrap(async (req, res) => {
  if (!mail.enabled()) fail(503, 'Password reset by email is not set up on this server. Ask the app admin to reset it.');
  const email = String(req.body?.email || '').trim().toLowerCase();
  C.rateLimit('forgot:' + req.ip, 10, 3600000); C.rateLimit('forgot:' + email, 3, 3600000);
  const u = q.get('SELECT * FROM users WHERE email=?', email);
  if (u && !u.banned) {
    const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
    q.run('INSERT OR REPLACE INTO password_resets (user_id, code_hash, expires_at, attempts, sent_at) VALUES (?,?,?,0,?)', u.id, hashCode(code), now() + 600000, now());
    mail.sendCode(u.email, u.name.split(' ')[0], code, config.appName, 'reset').catch(e => console.error('Mail error:', e.message));
  }
  res.json({ ok: true }); // same answer whether or not the email has an account
}));
r.post('/auth/reset', wrap((req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase(), code = String(req.body?.code || '').replace(/\D/g, ''), pw = String(req.body?.password || '');
  C.rateLimit('reset:' + req.ip, 20, 3600000); C.rateLimit('reset:' + email, 8, 3600000);
  if (pw.length < 8) fail(400, 'Use a password with at least 8 characters.');
  const u = q.get('SELECT * FROM users WHERE email=?', email);
  const row = u && q.get('SELECT * FROM password_resets WHERE user_id=?', u.id);
  if (!row || row.expires_at < now() || row.attempts >= 5) fail(400, 'That code has expired. Ask for a new one.');
  if (row.code_hash !== hashCode(code)) { q.run('UPDATE password_resets SET attempts=attempts+1 WHERE user_id=?', u.id); fail(400, 'That code is not right.'); }
  q.run('UPDATE users SET pass_hash=?, email_verified=1 WHERE id=?', C.hashPassword(pw), u.id);
  q.run('DELETE FROM sessions WHERE user_id=?', u.id); q.run('DELETE FROM password_resets WHERE user_id=?', u.id);
  res.json({ ok: true });
}));

// Log in with a one-time code sent to the email (no password needed)
r.post('/auth/otp/send', wrap(async (req, res) => {
  if (!mail.enabled()) fail(503, 'Login by email code is not set up on this server yet.');
  const email = String(req.body?.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) fail(400, 'Enter a valid email address.');
  C.rateLimit('otps:' + req.ip, 15, 3600000); C.rateLimit('otps:' + email, 5, 3600000);
  const u = q.get('SELECT * FROM users WHERE email=?', email);
  if (u && !u.banned) {
    const last = q.get('SELECT sent_at FROM login_codes WHERE user_id=?', u.id);
    if (!last || now() - last.sent_at > 45000) {
      const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
      q.run('INSERT OR REPLACE INTO login_codes (user_id, code_hash, expires_at, attempts, sent_at) VALUES (?,?,?,0,?)', u.id, hashCode(code), now() + 600000, now());
      try { await mail.sendCode(u.email, u.name.split(' ')[0], code, config.appName, 'login'); } catch (e) { console.error('Mail error:', e.message); fail(502, 'We could not send the email. Try again in a minute.'); }
    }
  }
  res.json({ ok: true }); // same answer whether or not the email has an account
}));
r.post('/auth/otp/verify', wrap((req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase(), code = String(req.body?.code || '').replace(/\D/g, '');
  C.rateLimit('otpv:' + req.ip, 30, 3600000); C.rateLimit('otpv:' + email, 10, 3600000);
  const u = q.get('SELECT * FROM users WHERE email=?', email);
  const row = u && q.get('SELECT * FROM login_codes WHERE user_id=?', u.id);
  if (!row || row.expires_at < now() || row.attempts >= 5) fail(400, 'That code has expired. Ask for a new one.');
  if (row.code_hash !== hashCode(code)) { q.run('UPDATE login_codes SET attempts=attempts+1 WHERE user_id=?', u.id); fail(400, 'That code is not right.'); }
  if (u.banned) fail(403, 'This account has been suspended for breaking the community rules.');
  q.run('DELETE FROM login_codes WHERE user_id=?', u.id);
  q.run('UPDATE users SET email_verified=1 WHERE id=?', u.id); // the code proves they own the address
  C.setSessionCookie(res, C.createSession(u.id, req.headers['user-agent']), req);
  res.json({ user: C.userProfile(q.get('SELECT * FROM users WHERE id=?', u.id), u.id) });
}));

r.post('/auth/login', wrap((req, res) => {
  const login = String(req.body?.login || '').trim().replace(/^@/, '');
  const password = String(req.body?.password || '');
  C.rateLimit('login:' + req.ip, 20, 600000);
  C.rateLimit('login:' + login.toLowerCase(), 8, 600000);
  const u = q.get('SELECT * FROM users WHERE username = ? OR email = ?', login, login);
  if (!u || !C.checkPassword(password, u.pass_hash)) fail(401, 'Wrong username or password.');
  if (u.banned) fail(403, 'This account has been suspended for breaking the community rules.');
  C.setSessionCookie(res, C.createSession(u.id, req.headers['user-agent']), req);
  res.json({ user: C.userProfile(u, u.id) });
}));

r.post('/auth/logout', (req, res) => {
  const s = C.userFromRequest(req);
  if (s) q.run('DELETE FROM sessions WHERE token = ?', C.hashToken(s.token));
  C.clearSessionCookie(res);
  res.json({ ok: true });
});

r.get('/me', C.requireAuth, (req, res) => {
  const unread = q.get('SELECT COUNT(*) n FROM notifications WHERE user_id=? AND read_at IS NULL', req.user.id).n;
  const unreadChats = q.get(`SELECT COUNT(*) n FROM messages m JOIN matches mt ON mt.id=m.match_id
    WHERE (mt.a_id=? OR mt.b_id=?) AND m.sender_id<>? AND m.read_at IS NULL AND m.deleted=0`, req.user.id, req.user.id, req.user.id).n;
  res.json({ user: C.userProfile(req.user, req.user.id), unread, unreadChats });
});

const GENDERS = ['male', 'female', 'nonbinary'];
const INTERESTED = ['male', 'female', 'everyone'];

r.patch('/me', C.requireAuth, wrap((req, res) => {
  const b = req.body || {};
  const u = req.user;
  const set = {};
  if ('name' in b) { const n = clean(b.name, 60); if (n.length < 2) fail(400, 'Enter your name.'); set.name = n; }
  if ('username' in b) {
    const un = V.username(b.username);
    if (un !== u.username.toLowerCase() && q.get('SELECT 1 x FROM users WHERE username = ?', un)) fail(409, 'That username is taken.');
    set.username = un;
  }
  if ('bio' in b) set.bio = clean(b.bio, 300);
  if ('gender' in b) { if (!GENDERS.includes(b.gender)) fail(400, 'Choose a gender.'); set.gender = b.gender; }
  if ('interestedIn' in b) { if (!INTERESTED.includes(b.interestedIn)) fail(400, 'Choose who you want to meet.'); set.interested_in = b.interestedIn; }
  if ('institute' in b) {
    const inst = config.institutes.find(i => i.name === b.institute); if (!inst) fail(400, 'Choose your institute.');
    set.institute = inst.name;
    if ('dept' in b && !inst.departments.includes(b.dept)) fail(400, 'Choose your department.');
  }
  if ('dept' in b) set.dept = clean(b.dept, 80);
  if ('year' in b) { if (!config.years.includes(b.year)) fail(400, 'Choose your year.'); set.year = b.year; }
  if ('spot' in b) set.spot = b.spot ? clean(b.spot, 60) : null;
  if ('interests' in b) set.interests = JSON.stringify([...new Set((b.interests || []).map(i => clean(i, 24)).filter(Boolean))].slice(0, 12));
  if ('prompts' in b) set.prompts = JSON.stringify((b.prompts || []).slice(0, 3).map(p => ({ q: clean(p.q, 80), a: clean(p.a, 160) })).filter(p => p.q && p.a));
  if ('avatar' in b) set.avatar = V.mediaUrl(b.avatar, { required: false });
  if ('photos' in b) set.photos = JSON.stringify((b.photos || []).slice(0, 6).map(p => V.mediaUrl(p)));
  if ('anthem' in b) set.anthem = b.anthem ? JSON.stringify(V.music(b.anthem)) : null;
  if ('discoverable' in b) set.discoverable = b.discoverable ? 1 : 0;
  if ('dmOpen' in b) set.dm_open = b.dmOpen ? 1 : 0;

  if (Object.keys(set).length) {
    q.run(`UPDATE users SET ${Object.keys(set).map(k => k + '=?').join(',')} WHERE id=?`, ...Object.values(set), u.id);
  }
  // Dating profile is ready once these are filled in.
  const f = q.get('SELECT * FROM users WHERE id=?', u.id);
  const ready = f.gender && f.interested_in && f.institute && f.dept && f.year && f.avatar;
  if (ready && !f.onboarded) q.run('UPDATE users SET onboarded=1 WHERE id=?', u.id);
  res.json({ user: C.userProfile(q.get('SELECT * FROM users WHERE id=?', u.id), u.id) });
}));

r.post('/me/password', C.requireAuth, wrap((req, res) => {
  C.rateLimit('pw:' + req.user.id, 6, 600000);
  if (!C.checkPassword(String(req.body?.current || ''), req.user.pass_hash)) fail(403, 'Your current password is wrong.');
  const next = String(req.body?.next || '');
  if (next.length < 8) fail(400, 'Use a password with at least 8 characters.');
  q.run('UPDATE users SET pass_hash=? WHERE id=?', C.hashPassword(next), req.user.id);
  q.run('DELETE FROM sessions WHERE user_id=? AND token<>?', req.user.id, C.hashToken(req.token));
  res.json({ ok: true });
}));

r.delete('/me', C.requireAuth, wrap((req, res) => {
  if (!C.checkPassword(String(req.body?.password || ''), req.user.pass_hash)) fail(403, 'Password is wrong.');
  q.run('DELETE FROM users WHERE id=?', req.user.id);
  C.clearSessionCookie(res);
  res.json({ ok: true });
}));

module.exports = r;
