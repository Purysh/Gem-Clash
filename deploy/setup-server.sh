#!/usr/bin/env bash
# One-time setup of a fresh Ubuntu 24.04 server for GEM CLASH. Run as root on the server:
#   DOMAIN=game.example.com BRANCH=main bash setup-server.sh
# The bot token comes from $BOT_TOKEN or from /root/gemclash-bot-token (deleted after use),
# otherwise it is prompted for. It is stored only in /opt/gemclash/.env (mode 600), never in git.
set -euo pipefail
: "${DOMAIN:?set DOMAIN}"
BRANCH="${BRANCH:-main}"
REPO_URL="${REPO_URL:-git@github.com:Purysh/Gem-Clash.git}"
APP_DIR=/opt/gemclash

export DEBIAN_FRONTEND=noninteractive
if ! command -v docker >/dev/null; then
  apt-get update -q && apt-get install -yq ca-certificates curl git ufw
  curl -fsSL https://get.docker.com | sh
fi
# Swap helps the frontend build on small droplets.
if ! swapon --show | grep -q /swapfile; then
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi
ufw allow OpenSSH && ufw allow 80/tcp && ufw allow 443 && ufw --force enable

# Read-only deploy key for the private repo: add the printed public key to GitHub
# (repo Settings → Deploy keys, read-only), then rerun this script.
if [ ! -f /root/.ssh/gemclash_deploy ]; then
  ssh-keygen -t ed25519 -N '' -C gemclash-droplet -f /root/.ssh/gemclash_deploy >/dev/null
fi
cat > /root/.ssh/config <<CFG
Host github.com
  IdentityFile /root/.ssh/gemclash_deploy
  StrictHostKeyChecking accept-new
CFG
if [ ! -d "$APP_DIR/.git" ]; then
  if ! git clone -b "$BRANCH" "$REPO_URL" "$APP_DIR"; then
    echo "Add this read-only deploy key to the GitHub repo, then rerun:"; cat /root/.ssh/gemclash_deploy.pub; exit 2
  fi
fi
cd "$APP_DIR"

if [ ! -f .env ]; then
  if [ -z "${BOT_TOKEN:-}" ] && [ -f /root/gemclash-bot-token ]; then BOT_TOKEN=$(tr -d ' \r\n' < /root/gemclash-bot-token); fi
  if [ -z "${BOT_TOKEN:-}" ]; then read -rsp "BOT_TOKEN: " BOT_TOKEN; echo; fi
  BOT_USERNAME=$(curl -fsS "https://api.telegram.org/bot${BOT_TOKEN}/getMe" | python3 -c 'import sys,json;print(json.load(sys.stdin)["result"]["username"])')
  PGPASS=$(openssl rand -hex 24)
  umask 077
  cat > .env <<ENV
ENV=production
DOMAIN=${DOMAIN}
BOT_TOKEN=${BOT_TOKEN}
BOT_USERNAME=${BOT_USERNAME}
APP_SHORT_NAME=${APP_SHORT_NAME:-}
WEBAPP_URL=https://${DOMAIN}
SESSION_SECRET=$(openssl rand -hex 32)
POSTGRES_USER=arena
POSTGRES_PASSWORD=${PGPASS}
POSTGRES_DB=arena
DATABASE_URL=postgresql+asyncpg://arena:${PGPASS}@postgres:5432/arena
REDIS_URL=redis://redis:6379/0
DEV_AUTH=false
CORS_ORIGINS=https://${DOMAIN}
INIT_DATA_MAX_AGE_SECONDS=3600
SESSION_TTL_SECONDS=1800
ENV
  rm -f /root/gemclash-bot-token
  echo "Wrote $APP_DIR/.env (mode 600)"
fi
echo '30 3 * * * root bash /opt/gemclash/deploy/backup.sh >> /var/log/gemclash-backup.log 2>&1' > /etc/cron.d/gemclash-backup
apt-get install -yq unattended-upgrades >/dev/null || true
bash deploy/update.sh
