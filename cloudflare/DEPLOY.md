# Deploy Sparks Rizz on Cloudflare (free plan, no card)

The app runs as one Cloudflare Worker. Your data lives in a Durable Object's SQLite database, uploaded photos and
voice notes are stored in that same database, and the website files are served from Cloudflare's network.

## 1. Deploy (Windows PowerShell)

Run these inside the **cloudflare** folder of the project (the folder that contains `wrangler.jsonc`). The build step
reads the `lib`, `routes` and `public` folders one level up, so do not move this folder out on its own.

```powershell
cd "D:\PROJECTS\sparks-rizz (1)\sparks-rizz\cloudflare"
npm install
npx wrangler login          # opens a browser, click Allow
npm run deploy
```

It prints your address, for example `https://sparks-rizz.yadnyeshpardeshi064.workers.dev`. Open it, sign up, done.
Run `npm run deploy` again any time you change something.

## 2. Make yourself admin

Sign up in the app first. Then open `wrangler.jsonc`, put your username in `SPARKS_ADMINS`, and run `npm run deploy`.
You will see "Moderation" in Settings.

## 3. Turn on email verification (optional, free)

Workers cannot send mail through Gmail SMTP, so this version uses Brevo (300 emails a day free, no card).

1. Create an account at brevo.com and verify a sender address (your Gmail works).
2. In Brevo: SMTP & API, API keys, create a key.
3. In PowerShell:
   ```powershell
   npx wrangler secret put SPARKS_BREVO_KEY      # paste the key
   ```
4. In `wrangler.jsonc` set `SPARKS_MAIL_FROM` to the sender address you verified, then `npm run deploy`.

Until both are set, email verification and "forgot password" stay off, and anyone can sign up with any email.
Set `SPARKS_ALLOWED_DOMAINS` to your college email domain to limit sign-ups to students.

## 4. Test it on your own PC first (optional)

```powershell
npm run dev
```

## What to expect on the free plan

- **100,000 requests a day** for the app. A campus pilot is fine. Photos are cached by the browser after the first view.
- **10 ms of CPU per request.** Password hashing is tuned for this (`SPARKS_SCRYPT_N`, default 2048). A very busy
  "For you" feed can come close to the limit. If you see errors under load, the $5/month Workers plan lifts this to 30 s.
- **Uploads:** photos up to 10 MB (the app shrinks them first), video up to 30 MB, audio up to 10 MB.
- **Backups:** the Admin panel has "Download an export" (JSON). Cloudflare also keeps 30 days of point-in-time history
  for Durable Object storage, restorable through Wrangler.
- Passwords are hashed with a lighter scrypt setting than the Node version to fit the CPU limit. Logins are rate limited.


## Optional: GIF search in chat

Chat always lets people send a GIF from their phone. To add a search box with trending GIFs:
1. Make a free API key at developers.giphy.com (create an app, choose API).
2. From the `cloudflare` folder run `npx wrangler secret put SPARKS_GIPHY_KEY` and paste the key.
3. Run `npm run deploy`.
