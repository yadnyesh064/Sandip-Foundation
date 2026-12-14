// Sends the verification email. Works with Gmail (use an App Password) or any SMTP server.
//   SPARKS_SMTP_USER=you@gmail.com   SPARKS_SMTP_PASS=<16-char app password>
//   optional: SPARKS_SMTP_HOST (default smtp.gmail.com), SPARKS_SMTP_PORT (default 465), SPARKS_MAIL_FROM
const nodemailer = require('nodemailer');

const user = process.env.SPARKS_SMTP_USER, pass = process.env.SPARKS_SMTP_PASS;
const enabled = () => !!(user && pass);
let transport = null;
const get = () => transport || (transport = nodemailer.createTransport({
  host: process.env.SPARKS_SMTP_HOST || 'smtp.gmail.com',
  port: Number(process.env.SPARKS_SMTP_PORT) || 465,
  secure: (Number(process.env.SPARKS_SMTP_PORT) || 465) === 465,
  auth: { user, pass },
}));

async function sendCode(to, name, code, appName, purpose = 'verify') {
  const reset = purpose === 'reset';
  const from = process.env.SPARKS_MAIL_FROM || `${appName} <${user}>`;
  const text = `Hi ${name},\n\nYour ${appName} ${reset ? 'password reset' : 'verification'} code is ${code}.\nIt expires in 10 minutes. ${reset ? 'If you did not ask for this, ignore this email.' : 'If you did not sign up, ignore this email.'}\n`;
  const html = `<div style="font-family:system-ui,Segoe UI,sans-serif;max-width:420px;margin:auto;padding:24px;border:2px solid #1b1030;border-radius:18px">
    <h2 style="margin:0 0 8px">Hi ${name.replace(/[<>&"]/g, '')},</h2><p style="margin:0 0 16px">${reset ? `Use this code to reset your ${appName} password:` : `Use this code to finish joining ${appName}:`}</p>
    <p style="font-size:34px;letter-spacing:8px;font-weight:800;margin:0 0 16px">${code}</p>
    <p style="color:#666;margin:0">It expires in 10 minutes. ${reset ? 'If you did not ask for this, you can ignore this email. Your password has not changed.' : 'If you did not sign up, you can ignore this email.'}</p></div>`;
  if (process.env.SPARKS_MAIL_TEST) { global.__lastMail = { to, code }; if (process.env.SPARKS_MAIL_TEST === 'log') console.log('[mail-test]', to, code); return; }
  await get().sendMail({ from, to, subject: `${code} is your ${appName} ${reset ? 'password reset' : ''} code`, text, html });
}
module.exports = { enabled: () => enabled() || !!process.env.SPARKS_MAIL_TEST, sendCode };
