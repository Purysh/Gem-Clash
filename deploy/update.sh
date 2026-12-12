#!/usr/bin/env bash
# Pull the deployed branch and rebuild/restart. Run on the server: bash /opt/gemclash/deploy/update.sh
set -euo pipefail
cd /opt/gemclash
git pull --ff-only
docker compose -f deploy/docker-compose.prod.yml --env-file .env up -d --build --remove-orphans
docker image prune -f >/dev/null
docker compose -f deploy/docker-compose.prod.yml --env-file .env ps
