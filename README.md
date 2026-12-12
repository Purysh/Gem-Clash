# MATCH ARENA

Оригінальна змагальна три-в-ряд дуель 1v1 для Telegram Mini App: спільне поле 7×7, шість героїв зі здібностями, детермінований серверний рушій.

**Статус:** етапи 1–2 готові: тренувальний матч з ботом працює від входу до нагороди. Див. [docs/PROGRESS.md](docs/PROGRESS.md) і [docs/DEVELOPMENT_ROADMAP.md](docs/DEVELOPMENT_ROADMAP.md).

## Швидкий старт (локально, без Telegram)
```bash
python3 -m venv .venv && .venv/bin/pip install -r backend/requirements-dev.txt
cd backend && DEV_AUTH=true ../.venv/bin/uvicorn app.main:app --port 8000 &
cd frontend && npm ci && VITE_DEV_AUTH=true npx vite
# відкрийте http://localhost:5173
```
У Telegram: створіть бота в @BotFather, вкажіть HTTPS-адресу клієнта як Mini App, заповніть `.env` за зразком `.env.example`.

Документація: [GDD](docs/GAME_DESIGN_DOCUMENT.md) · [ТЗ](docs/TECHNICAL_SPECIFICATION.md) · [Економіка](docs/ECONOMY_BALANCE.md) · [UI/UX](docs/UI_UX_SPECIFICATION.md) · [Безпека](docs/SECURITY.md) · [Тест-план](docs/TEST_PLAN.md) · [CLAUDE.md](CLAUDE.md)
