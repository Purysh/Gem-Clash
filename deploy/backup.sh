#!/usr/bin/env bash
# Daily PostgreSQL dump, keeps the last 14. Installed as a cron job by setup-server.sh:
#   30 3 * * * root bash /opt/gemclash/deploy/backup.sh
set -euo pipefail
DIR=/var/backups/gemclash
mkdir -p "$DIR" && chmod 700 "$DIR"
cd /opt/gemclash
set -a; . ./.env; set +a
F="$DIR/gemclash-$(date -u +%Y%m%d-%H%M%S).sql.gz"
docker compose -f deploy/docker-compose.prod.yml --env-file .env exec -T postgres \
  pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB" | gzip > "$F"
chmod 600 "$F"
ls -1t "$DIR"/gemclash-*.sql.gz | tail -n +15 | xargs -r rm -f
