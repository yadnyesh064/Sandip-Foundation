# Deploying Sparks Rizz

The app is one Node process plus a `data/` folder (SQLite database and uploads). Whatever host you pick must keep that folder between restarts and run exactly one copy of the app.

## Settings (environment variables)
| Variable | Meaning |
|---|---|
| `SPARKS_HTTPS=1` | Marks the login cookie Secure. Set it whenever you serve over HTTPS. |
| `SPARKS_TRUST_PROXY=1` | Set when behind a proxy so rate limits see real visitor IPs. |
| `SPARKS_SMTP_USER` / `SPARKS_SMTP_PASS` | Turns on email verification. Use a Gmail address and an App Password (Google account > Security > 2-step verification > App passwords). New accounts get a 6-digit code and cannot post, swipe or chat until they enter it. Leave empty to skip verification. |
| `SPARKS_ADMINS` | Comma-separated usernames or emails that get the Moderation panel (Settings, then Moderation): review reports, remove content, suspend accounts. Example: `yourusername`. |
| `SPARKS_CONTACT_EMAIL` | Shown on the privacy policy and terms pages (`/privacy`, `/terms`) for questions and data requests. |
| `SPARKS_ALLOWED_DOMAINS` | Comma-separated email domains allowed to sign up, e.g. `sandipuniversity.edu.in`. |
| `SPARKS_APP_NAME`, `SPARKS_CAMPUS` | Branding text. |
| `SPARKS_DATA` | Folder for the database and uploads (default `./data`). |
| `PORT` | Port to listen on (default 5000). |

## Option A: your own server or VPS (cheapest, full control)
1. Get a small Linux VPS (1 GB RAM is enough) and point a domain's DNS A record at it.
2. Install Docker, then `git clone` your repo onto the server.
3. `cp .env.example .env`, edit `DOMAIN` and `SPARKS_ALLOWED_DOMAINS`.
4. `docker compose up -d`. Visit `https://your-domain`. Caddy fetches the certificate itself.
5. Update later with `git pull && docker compose up -d --build`.

## Option B: Render
1. Push the repo to GitHub. In Render choose New, Blueprint, and select the repo.
2. Enter `SPARKS_ALLOWED_DOMAINS` when asked. The blueprint adds a 5 GB disk, which requires a paid instance. Free instances lose files on restart, so do not use them.

## Option C: Fly.io
```
fly launch --copy-config --no-deploy
fly volumes create sparks_data --size 3
fly deploy
```

## Backups
Copy the `data/` folder regularly (`sparks.db`, `sparks.db-wal`, `uploads/`). With Docker: `docker run --rm -v sparks-data:/d -v $PWD:/b alpine tar czf /b/backup.tgz -C /d .`

## Before announcing it
- Set `SPARKS_ALLOWED_DOMAINS` so only campus emails can join.
- Create an account, post, add music and message from two phones to check everything on your real network.
- Decide who reviews reports (the `reports` table in `data/sparks.db`).
- Add a privacy policy and terms of use.
