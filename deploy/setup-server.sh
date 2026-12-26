#!/usr/bin/env bash
# One-command setup for a fresh Ubuntu/Debian server (Oracle Always Free, Hetzner, DigitalOcean, ...).
# Run as root. Safe to run again: it updates the app and keeps your data.
#
#   sudo -i
#   export DOMAIN=sandipsparks.duckdns.org        # leave empty to serve plain http on port 80
#   export SMTP_USER=you@gmail.com SMTP_PASS="xxxx xxxx xxxx xxxx"   # Gmail App Password (email codes)
#   export ADMINS=yourusername  CONTACT=you@gmail.com
#   curl -fsSL https://raw.githubusercontent.com/yadnyesh064/Sandip-Foundation/main/deploy/setup-server.sh | bash
set -euo pipefail

REPO="${REPO:-https://github.com/yadnyesh064/Sandip-Foundation.git}"
BRANCH="${BRANCH:-main}"
APP_DIR=/opt/sparks
ENV_FILE=/etc/sparks.env
DOMAIN="${DOMAIN:-}"

[ "$(id -u)" -eq 0 ] || { echo "Run as root: sudo -i"; exit 1; }
say() { printf '\n==> %s\n' "$*"; }

say "Installing packages"
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y git curl ca-certificates sqlite3 gnupg debian-keyring debian-archive-keyring apt-transport-https

# small servers (1 GB) need swap or npm and node can run out of memory
if [ "$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo)" -lt 2000 ] && ! swapon --show | grep -q .; then
  say "Adding 1 GB swap"
  fallocate -l 1G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

# Sparks needs Node 22.13+ (it uses the built-in SQLite)
need_node=1
if command -v node >/dev/null; then
  v="$(node -p 'process.versions.node')"
  if [ "$(printf '%s\n22.13.0\n' "$v" | sort -V | head -1)" = "22.13.0" ]; then need_node=0; fi
fi
if [ "$need_node" -eq 1 ]; then
  say "Installing Node 22"
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi
node -v

say "Opening ports 80 and 443"
if command -v ufw >/dev/null && ufw status | grep -q "Status: active"; then
  ufw allow 80/tcp; ufw allow 443/tcp
fi
# Oracle's Ubuntu images ship with iptables rules that block web traffic
if command -v iptables >/dev/null && iptables -S INPUT | grep -q REJECT; then
  for p in 80 443; do iptables -C INPUT -p tcp --dport "$p" -j ACCEPT 2>/dev/null || iptables -I INPUT 1 -p tcp --dport "$p" -j ACCEPT; done
  apt-get install -y iptables-persistent && netfilter-persistent save
fi

say "Getting the app"
id sparks >/dev/null 2>&1 || useradd --system --home "$APP_DIR" --shell /usr/sbin/nologin sparks
if [ -d "$APP_DIR/.git" ]; then
  git -C "$APP_DIR" fetch origin "$BRANCH" && git -C "$APP_DIR" reset --hard "origin/$BRANCH"
else
  git clone --branch "$BRANCH" "$REPO" "$APP_DIR"
fi
mkdir -p "$APP_DIR/data" /opt/backups
(cd "$APP_DIR" && npm ci --omit=dev)
chown -R sparks:sparks "$APP_DIR/data"

say "Writing settings to $ENV_FILE"
if [ -n "$DOMAIN" ]; then https=1; else https=0; fi
umask 077
cat > "$ENV_FILE" <<EOT
PORT=5000
SPARKS_HTTPS=$https
SPARKS_TRUST_PROXY=1
SPARKS_DATA=$APP_DIR/data
SPARKS_SMTP_USER=${SMTP_USER:-}
SPARKS_SMTP_PASS=${SMTP_PASS:-}
SPARKS_ADMINS=${ADMINS:-}
SPARKS_CONTACT_EMAIL=${CONTACT:-${SMTP_USER:-}}
SPARKS_ALLOWED_DOMAINS=${ALLOWED_DOMAINS:-}
EOT
chmod 600 "$ENV_FILE"; umask 022

say "Creating the service"
cat > /etc/systemd/system/sparks.service <<'EOT'
[Unit]
Description=Sparks Rizz
After=network.target

[Service]
User=sparks
WorkingDirectory=/opt/sparks
EnvironmentFile=/etc/sparks.env
ExecStart=/usr/bin/node server.js
Restart=always
RestartSec=3
NoNewPrivileges=true
ProtectSystem=full
ReadWritePaths=/opt/sparks/data

[Install]
WantedBy=multi-user.target
EOT
systemctl daemon-reload
systemctl enable sparks
systemctl restart sparks

say "Installing Caddy (automatic HTTPS)"
if ! command -v caddy >/dev/null; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor --yes -o /usr/share/keyrings/caddy.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy.list
  apt-get update -y && apt-get install -y caddy
fi
cat > /etc/caddy/Caddyfile <<EOT
${DOMAIN:-:80} {
    encode gzip
    reverse_proxy localhost:5000 {
        flush_interval -1
    }
}
EOT
systemctl enable caddy && systemctl restart caddy

say "Daily backup of uploads (the database is snapshotted by the app itself in data/backups)"
cat > /etc/cron.daily/sparks-backup <<'EOT'
#!/bin/bash
cp -f /opt/sparks/data/backups/sparks-*.db /opt/backups/ 2>/dev/null
tar -czf /opt/backups/uploads-$(date +%F).tgz -C /opt/sparks/data uploads 2>/dev/null
find /opt/backups -type f -mtime +7 -delete
EOT
chmod +x /etc/cron.daily/sparks-backup

say "Checking"
sleep 3
if curl -fsS localhost:5000/healthz; then echo; else echo "App did not answer. Run: journalctl -u sparks -n 50"; exit 1; fi
echo
echo "Done. Open: ${DOMAIN:+https://$DOMAIN}${DOMAIN:-http://YOUR_SERVER_IP}"
echo "Logs:    journalctl -u sparks -f"
echo "Update:  re-run this script, or: cd $APP_DIR && git pull && npm ci --omit=dev && systemctl restart sparks"
