// Gmail OTP login for an Express app.
// Install:  npm install nodemailer
// Env vars: GMAIL_USER, GMAIL_APP_PASSWORD
//
// Usage in server.js:
//   const createOtpRouter = require('./otp-auth');
//   app.use(express.json());
//   app.use('/auth/otp', createOtpRouter({
//     onVerified: async (email, req, res) => {
//       // Find or create the user, start your session or token here, then respond.
//       res.json({ ok: true, email });
//     }
//   }));

const crypto = require('crypto');

const TTL_MS = 5 * 60 * 1000;   // code lifetime
const RESEND_MS = 60 * 1000;    // wait between sends
const MAX_ATTEMPTS = 5;

function createOtpStore(now = Date.now) {
  const codes = new Map(); // in memory: cleared on restart, single server only
  const secret = crypto.randomBytes(32);
  const hash = (c) => crypto.createHmac('sha256', secret).update(c).digest();

  return {
    issue(email) {
      const old = codes.get(email);
      if (old && now() - old.sentAt < RESEND_MS) return null;
      const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
      codes.set(email, { hash: hash(code), sentAt: now(), attempts: 0 });
      return code;
    },
    verify(email, code) {
      const e = codes.get(email);
      if (!e || now() - e.sentAt > TTL_MS || e.attempts >= MAX_ATTEMPTS) return false;
      e.attempts++;
      if (!crypto.timingSafeEqual(e.hash, hash(String(code)))) return false;
      codes.delete(email); // one-time use
      return true;
    },
    discard(email) { codes.delete(email); }
  };
}

const normalize = (v) => String(v || '').trim().toLowerCase();
const isGmail = (v) => /^[a-z0-9._%+-]+@gmail\.com$/.test(v);

function createOtpRouter({ onVerified }) {
  const router = require('express').Router();
  const nodemailer = require('nodemailer');
  const { GMAIL_USER, GMAIL_APP_PASSWORD } = process.env;
  if (!GMAIL_USER || !GMAIL_APP_PASSWORD) {
    throw new Error('Set GMAIL_USER and GMAIL_APP_PASSWORD');
  }
  const mailer = nodemailer.createTransport({
    service: 'gmail',
    auth: { user: GMAIL_USER, pass: GMAIL_APP_PASSWORD }
  });
  const store = createOtpStore();
  const hits = new Map(); // simple per-IP send limit
  setInterval(() => hits.clear(), 60 * 60 * 1000).unref();

  router.post('/send', async (req, res) => {
    const email = normalize(req.body && req.body.email);
    if (!isGmail(email)) return res.status(400).json({ error: 'Enter a Gmail address' });
    const count = (hits.get(req.ip) || 0) + 1;
    hits.set(req.ip, count);
    const code = count <= 20 ? store.issue(email) : null;
    if (!code) return res.status(429).json({ error: 'Please wait before asking again' });
    try {
      await mailer.sendMail({
        from: GMAIL_USER,
        to: email,
        subject: 'Your login code',
        text: `Your code is ${code}. It expires in 5 minutes.`
      });
      res.json({ ok: true });
    } catch (err) {
      store.discard(email);
      console.error('OTP email failed:', err.message);
      res.status(502).json({ error: 'Could not send the email' });
    }
  });

  router.post('/verify', async (req, res, next) => {
    const email = normalize(req.body && req.body.email);
    if (!store.verify(email, req.body && req.body.code)) {
      return res.status(401).json({ error: 'Wrong or expired code' });
    }
    try { await onVerified(email, req, res); } catch (err) { next(err); }
  });

  return router;
}

module.exports = createOtpRouter;
module.exports.createOtpStore = createOtpStore;
