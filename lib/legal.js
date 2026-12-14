// Privacy policy and terms pages, filled in from config.json and env. Served at /privacy and /terms.
const C = require('./core');

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} - ${esc(C.config.appName)}</title><link rel="stylesheet" href="/css/base.css"><link rel="stylesheet" href="/css/theme.css">
<style>.doc{max-width:720px;margin:0 auto;padding:28px 20px 64px;line-height:1.6}.doc h1{font:800 2.2rem/1.05 var(--font-display);margin:18px 0 6px}.doc h2{font:800 1.2rem var(--font-display);margin:28px 0 6px}
.doc p,.doc li{margin:8px 0}.doc ul{list-style:disc;padding-left:22px}.doc .when{color:var(--ink-3);font-size:.9rem}.doc a{color:var(--spark-2);font-weight:600}.back{display:inline-block;margin-top:6px;font-weight:700}</style></head>
<body><main class="doc"><a class="back" href="/">&larr; Back to ${esc(C.config.appName)}</a>${body}</main></body></html>`;

module.exports = app => {
  const contact = () => process.env.SPARKS_CONTACT_EMAIL || process.env.SPARKS_SMTP_USER || 'the app administrator';
  const name = () => esc(C.config.appName), campus = () => esc(C.config.campus);
  const updated = 'December 2026';
  const mail = () => { const c = contact(); return c.includes('@') ? `<a href="mailto:${esc(c)}">${esc(c)}</a>` : esc(c); };

  app.get('/privacy', (req, res) => res.type('html').send(page('Privacy policy', `
<h1>Privacy policy</h1><p class="when">Last updated ${updated}</p>
<p>${name()} is a social and dating app for students of ${campus()}. This page explains what we collect, why, and the choices you have.</p>
<h2>What we collect</h2><ul>
<li><b>Account details:</b> name, username, email, date of birth (we show your age, never your birthday) and a password, which we store only as a salted hash.</li>
<li><b>Profile details you add:</b> photos, bio, gender, who you want to meet, institute, department, year, favourite spot, interests, prompts and a profile song.</li>
<li><b>What you share:</b> posts, Moments (stories), comments, likes, saves, messages, voice notes, confessions, hangout check-ins, swipes, Secret Crush picks and Daily Spark answers.</li>
<li><b>Technical data:</b> a login cookie, your last active time and your device's browser type. We do not use advertising trackers.</li></ul>
<h2>How we use it</h2><ul><li>To run the app: show your profile, match you, deliver messages and send notifications.</li>
<li>To send you emails you need: a verification code or a password reset code.</li>
<li>To keep people safe: reviewing reports and suspending accounts that break the rules.</li>
<li>To improve what you see: the feed is ranked using your own likes, saves, comments and follows. This happens on our server and the data is not sold or shared.</li></ul>
<h2>Who can see what</h2><ul><li>Your profile, posts and Moments are visible to other signed-in users of the app. You can block anyone.</li>
<li>Messages are visible only to you and the person you are chatting with. If a message is reported, an administrator can read the reported message.</li>
<li>Secret Crush picks are private. The other person only learns that someone picked them, and only sees who if you both pick each other.</li>
<li>Confessions are posted without your name. Other students cannot see who wrote them.</li></ul>
<h2>Third parties</h2><p>We do not sell your data. Music search sends the words you type to Apple's public iTunes Search service, without your account details. Verification emails are sent through an email provider (Gmail or another SMTP server chosen by the administrator).</p>
<h2>How long we keep data</h2><ul><li>Moments disappear after 24 hours.</li><li>Everything else stays until you delete it or delete your account.</li>
<li>Deleting your account (Settings, then Delete account) permanently removes your profile, posts, Moments, matches and messages.</li></ul>
<h2>Your rights</h2><p>You can edit your details in Settings, download or delete your data by asking us, and delete your account at any time. You must be 18 or older to use ${name()}. If you believe an account belongs to someone under 18, report it or write to us and we will remove it.</p>
<h2>Security</h2><p>Passwords are hashed, sessions use secure cookies, uploads are checked before they are stored and requests are rate limited. No system is perfectly secure, so please use a strong password you do not use elsewhere.</p>
<h2>Contact and complaints</h2><p>Questions, data requests or complaints: ${mail()}. We may update this policy and will change the date above when we do.</p>`)));

  app.get('/terms', (req, res) => res.type('html').send(page('Terms of use', `
<h1>Terms of use</h1><p class="when">Last updated ${updated}</p>
<p>By creating an account on ${name()} you agree to these terms.</p>
<h2>Who can join</h2><ul><li>You must be at least 18 years old and be a student, staff member or otherwise connected to ${campus()}.</li><li>Give true information. One person, one account.</li></ul>
<h2>How to behave</h2><p>Be respectful. Do not:</p><ul>
<li>harass, threaten, stalk or pressure anyone, or share someone's private information or images without consent;</li>
<li>post sexual content involving minors, nudity, violence, hate, scams or anything illegal;</li>
<li>pretend to be someone else, ask others for money, or spam;</li>
<li>try to break, scrape or overload the service.</li></ul>
<h2>Your content</h2><p>You own what you post. You give ${name()} permission to store and show it to other users so the app can work. Do not post things you do not have the right to share, including music you upload.</p>
<h2>Safety</h2><p>Meet in public places on campus, tell a friend where you are going, and never send money. Report anyone who makes you uncomfortable using the Report option. We review reports and may remove content or suspend accounts. In an emergency, contact campus security or the police.</p>
<h2>Suspension and deletion</h2><p>We may remove content or suspend accounts that break these terms. You can delete your account at any time in Settings.</p>
<h2>No guarantees</h2><p>${name()} is provided as is. We cannot verify every user and are not responsible for what users say or do, online or in person. The service may change or be unavailable from time to time.</p>
<h2>Contact</h2><p>${mail()}. See also our <a href="/privacy">privacy policy</a>.</p>`)));
};
