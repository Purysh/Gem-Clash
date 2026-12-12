# CLAUDE.md — правила роботи з репозиторієм MATCH ARENA

## Структура
- `backend/engine/` — детермінований рушій (чистий Python, без I/O і годинника). Будь-яка зміна поведінки → підняти `ENGINE_VERSION`; зміна параметрів → нова `Rules.version`.
- `backend/app/` — FastAPI: `main.py` (маршрути, WS), `matches.py` (живі матчі, таймери, бот, нагороди), `security.py`, `ledger.py`, `economy.py`, `db.py`.
- `backend/migrations/` — Alembic. Змінив модель → `alembic revision --autogenerate`, перевір upgrade/downgrade на PostgreSQL.
- `bot/` — aiogram 3. `frontend/` — React + Phaser 4 (див. `node_modules/phaser/skills/` — v4 відрізняється від v3).
- `docs/` — GDD, ТЗ, економіка, UI/UX, безпека, тест-план, дорожня карта, прогрес.

## Непорушні правила
1. Сервер — джерело істини. Клієнт надсилає лише наміри.
2. RNG — тільки з seed матчу. Не залежить від покупок, програшів, платоспроможності.
3. Баланси змінюються лише через `ledger.apply_delta` з ключем ідемпотентності, у транзакції.
4. Не показувати кнопки нереалізованих функцій.
5. Секрети — лише в `.env`. `DEV_AUTH` ніколи в production.
6. Без production-деплою, реальних платежів і незворотних операцій без окремого дозволу власника.
7. Оригінальний контент: жодних назв, графіки, звуків чи текстів Match Masters/Candivore.
8. Функція «готова» лише після тестів; оновлюй `docs/PROGRESS.md`.

## Команди
```bash
cd backend && ../.venv/bin/pytest -q
cd backend && ../.venv/bin/python -m scripts.simulate --games 40
cd frontend && npm test && npm run build
# локальний запуск
cd backend && DEV_AUTH=true ../.venv/bin/uvicorn app.main:app --port 8000
cd frontend && VITE_DEV_AUTH=true npx vite
```
