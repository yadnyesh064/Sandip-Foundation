# Sparks Rizz

A campus dating and social app: swipe and match, real-time chat, plus an Instagram-style layer of
stories, posts, follows, comments, music and filters. Everything is real and starts empty. There is no demo data.

## Run it
1. Install Node.js 22.13 or newer (the current LTS is fine): https://nodejs.org
2. Windows: double-click `launcher.bat`. Mac/Linux: run `./start.sh`.
3. Open http://localhost:5000, create an account and finish the 4-step profile setup.

To let phones on the same Wi-Fi join, open `http://<your-computer-ip>:5000` on them.
For the public internet put it behind HTTPS and set `SPARKS_HTTPS=1`.

## What is in it
- **Accounts**: username/email + password (scrypt hashed), 18+ date-of-birth check, sessions, change password, delete account.
- **Discover**: swipe deck (drag, buttons or arrow keys), 3 Sparks a day, boost, filters (age, institute, year, interest), "liked you" list, matches.
- **Chat**: real-time over Server-Sent Events, typing indicator, read receipts, photos, reactions, unsend, unmatch.
- **Stories**: photo/video, 12 filters + adjust sliders, text, emoji, @mentions, places, drawing, music; 24-hour expiry, viewers list, likes, replies into chat.
- **Posts**: up to 10 photos/videos per post, per-photo filters, music, location, captions with #tags and @mentions, likes, threaded comments, save, share to a match.
- **Social**: follow, followers/following, search people and tags, explore, notifications, block, report.
- **Campus**: hangout check-ins at campus spots, anonymous confessions.
- **Safety**: CSRF header, rate limits, upload sniffing by file signature, blocked users hidden everywhere.

## Configure
Edit `config.json`: app name, campus, institutes/departments, years, spots, interests, prompts,
`allowedEmailDomains` (e.g. `["sandipuniversity.edu.in"]` to only allow campus emails) and `port`.

## Music
Song search uses Apple's public iTunes Search API and plays its official 30-second previews with artwork and artist.
Users can also upload their own audio. Full songs are not available: that needs a licensed music provider.
Search needs an internet connection on the server.

## Data
Everything lives in `data/` (`sparks.db` + `uploads/`). Back that folder up. Delete it to reset the app.
Reports are stored in the `reports` table; open it with any SQLite viewer to moderate.

## Not included yet (be honest before going public)
- Email/OTP verification of campus emails (needs an SMTP service). Use `allowedEmailDomains` meanwhile.
- A moderation dashboard, push notifications, and video filters baked into the file (filters are applied when viewing).

`npm test` runs 48 end-to-end API checks against a throwaway database.

## Deploy
See DEPLOY.md for Docker + HTTPS, Render and Fly.io. Quick Docker run:
```
docker build -t sparks-rizz .
docker run -d -p 5000:5000 -v sparks-data:/app/data -e SPARKS_HTTPS=1 -e SPARKS_TRUST_PROXY=1 sparks-rizz
```
Put it behind an HTTPS reverse proxy (Caddy, Nginx). The `data` volume holds the database and uploads, so keep it persistent and back it up.

## What makes Sparks different

- **Daily Spark**: one campus-wide question a day. Answer to see everyone else's answers on sticky notes, with a campus match score.
- **Secret Crush**: pick up to 3 people. They only learn that someone picked them (a count, never a name). If it is mutual, you both get a match.
- **Voice notes** in chat, **Moments** that vanish after 24 hours, posts with music and filters.
- **For you** feed ranked by likes, comments, saves, how recent a post is, who you engage with and the hashtags you like.
- **Email verification** with a 6-digit code (Gmail SMTP), see `DEPLOY.md`.
- **Installable app and APK**: works as a PWA (Add to Home screen) and can be packaged as an Android APK, see `DEPLOY.md`.
- **Moderation and backups**: admin panel for reports, and automatic daily database snapshots.
