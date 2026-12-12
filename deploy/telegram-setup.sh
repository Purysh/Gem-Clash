#!/usr/bin/env bash
# Configure the bot via Bot API using the token in /opt/gemclash/.env (never printed):
# command list (uk + default), Mini App menu button, descriptions. Run on the server.
set -euo pipefail
set -a; . /opt/gemclash/.env; set +a
API="https://api.telegram.org/bot${BOT_TOKEN}"
call() { curl -fsS -X POST "$API/$1" -H 'Content-Type: application/json' -d "$2" | python3 -c 'import sys,json;r=json.load(sys.stdin);print("'"$1"'", "ok" if r.get("ok") else r)'; }
CMDS='[{"command":"start","description":"Відкрити гру"},{"command":"help","description":"Довідка"},{"command":"support","description":"Підтримка"},{"command":"paysupport","description":"Питання щодо оплат"},{"command":"terms","description":"Правила"}]'
call setMyCommands "{\"commands\":$CMDS}"
call setMyCommands "{\"commands\":$CMDS,\"language_code\":\"uk\"}"
call setChatMenuButton "{\"menu_button\":{\"type\":\"web_app\",\"text\":\"Грати\",\"web_app\":{\"url\":\"${WEBAPP_URL}\"}}}"
call setMyShortDescription '{"short_description":"GEM CLASH — PvP-дуелі три-в-ряд на спільному полі."}'
call setMyDescription '{"description":"GEM CLASH — дуелі три-в-ряд на спільному полі з героями та каскадами. Натисніть «Грати», щоб почати."}'
call deleteWebhook '{"drop_pending_updates":false}'   # the bot uses long polling
curl -fsS "$API/getChatMenuButton" | python3 -c 'import sys,json;print("menu:",json.load(sys.stdin)["result"])'
