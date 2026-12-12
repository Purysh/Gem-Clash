# Розгортання GEM CLASH на один сервер (DigitalOcean)

Стек: Docker Compose — PostgreSQL 16, Redis 7, backend (FastAPI + Alembic), bot (aiogram, long polling),
frontend (nginx зі збіркою Vite), Caddy (HTTPS від Let's Encrypt). Назовні відкриті лише 22/80/443.

## Перший запуск
1. Droplet Ubuntu 24.04 (рекомендовано 1 vCPU / 2 GB, регіон FRA1), A-запис домену → IP дроплета
   (без власного домену підходить `<ip-з-дефісами>.sslip.io`).
2. На сервері від root:
   ```bash
   # скопіюйте deploy/setup-server.sh на сервер (scp), потім:
   DOMAIN=game.example.com BRANCH=main bash setup-server.sh
   ```
   Скрипт ставить Docker, swap, firewall, створює read-only deploy key (додайте його в GitHub → Settings →
   Deploy keys і запустіть скрипт ще раз), генерує `/opt/gemclash/.env` (права 600) і запускає стек.
   Токен бота береться з `$BOT_TOKEN` або з `/root/gemclash-bot-token` (файл видаляється), інакше запитується.
3. Налаштування бота: `bash /opt/gemclash/deploy/telegram-setup.sh` — команди, кнопка меню «Грати», описи.
   Main Mini App (кнопка в профілі бота) та short name для інвайт-посилань задаються в @BotFather → Bot Settings.

## Оновлення
`bash /opt/gemclash/deploy/update.sh` — git pull, перебудова, перезапуск; міграції Alembic виконуються при старті backend.

## Резервні копії
Щодня о 03:30 UTC `deploy/backup.sh` робить дамп бази в `/var/backups/gemclash` (останні 14).
Відновлення: `gunzip -c файл.sql.gz | docker compose -f deploy/docker-compose.prod.yml --env-file .env exec -T postgres psql -U arena arena`.

## Правила
Секрети лише в `/opt/gemclash/.env` на сервері. `DEV_AUTH=false`, `ENV=production`. Платежі Stars — лише тестове середовище.
