// Verification and reset emails through Brevo's HTTPS API (Workers cannot open SMTP connections).
// Needs SPARKS_BREVO_KEY (secret) and SPARKS_MAIL_FROM (a sender you verified in Brevo). Without both, email verification stays off.
const key = () => process.env.SPARKS_BREVO_KEY, from = () => process.env.SPARKS_MAIL_FROM;
const enabled = () => !!(key() && from());

async function sendCode(to, name, code, appName, purpose = 'verify') {
  const reset = purpose === 'reset', login = purpose === 'login';
  const what = reset ? 'password reset' : login ? 'login' : 'verification';
  const safe = String(name).replace(/[<>&"]/g, '');
  const text = `Hi ${safe},\n\nYour ${appName} ${what} code is ${code}.\nIt expires in 10 minutes. ${reset || login ? 'If you did not ask for this, ignore this email.' : 'If you did not sign up, ignore this email.'}\n`;
  const html = `<div style="font-family:system-ui,Segoe UI,sans-serif;max-width:420px;margin:auto;padding:24px;border:2px solid #1b1030;border-radius:18px">
    <h2 style="margin:0 0 8px">Hi ${safe},</h2><p style="margin:0 0 16px">${reset ? `Use this code to reset your ${appName} password:` : login ? `Use this code to log in to ${appName}:` : `Use this code to finish joining ${appName}:`}</p>
    <p style="font-size:34px;letter-spacing:8px;font-weight:800;margin:0 0 16px">${code}</p>
    <p style="color:#666;margin:0">It expires in 10 minutes. ${reset ? 'If you did not ask for this, you can ignore this email. Your password has not changed.' : login ? 'If you did not ask for this, you can ignore this email. Nobody can get in without the code.' : 'If you did not sign up, you can ignore this email.'}</p></div>`;
  if (process.env.SPARKS_MAIL_TEST) { globalThis.__lastMail = { to, code }; return; }
  const r = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': key(), 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ sender: { name: appName, email: from() }, to: [{ email: to }], subject: `${code} is your ${appName} ${reset ? 'password reset ' : login ? 'login ' : ''}code`, htmlContent: html, textContent: text }),
  });
  if (!r.ok) throw new Error('Brevo ' + r.status + ' ' + (await r.text()).slice(0, 200));
}
module.exports = { enabled: () => enabled() || !!process.env.SPARKS_MAIL_TEST, sendCode };
