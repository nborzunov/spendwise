# Finance Tracker Bot

Telegram bot for tracking personal finances: category budgets, daily/weekly/monthly reports, overspend alerts.

Backed by PostgreSQL. SQLite is not supported.

## Local development (Docker)

Requires Docker with the Compose plugin (`docker compose`).

1. Create a `.env` file with your bot token:
   ```bash
   cp .env.example .env
   ```
   Set `BOT_TOKEN` (get one from [@BotFather](https://t.me/BotFather)). You can ignore the `DATABASE_URL` in `.env` — docker-compose overrides it to point at the local `db` service.

2. Build and start the stack:
   ```bash
   docker compose up --build
   ```
   This starts:
   - `db` — PostgreSQL 16 reachable from the host on `localhost:5433` (user/pass/db all `finance`). Inside the compose network the bot reaches it as `db:5432`.
   - `bot` — the Python app, mounted from the repo at `/app`

3. After editing code, restart the bot to pick up changes:
   ```bash
   docker compose restart bot
   ```
   (Python long-polling doesn't auto-reload; the source is mounted so no rebuild is needed.)

4. Stop everything:
   ```bash
   docker compose down
   ```
   To also wipe the database volume:
   ```bash
   docker compose down -v
   ```

### Running tests

Tests run against a real Postgres instance. With `docker compose up` running, point them at the local DB:
```bash
TEST_DATABASE_URL=postgresql://finance:finance@localhost:5433/finance \
  uv run pytest
```

Or in a separate disposable DB:
```bash
docker run --rm -d --name ft-test-db -p 5434:5432 \
  -e POSTGRES_USER=finance -e POSTGRES_PASSWORD=finance -e POSTGRES_DB=finance \
  postgres:16-alpine
TEST_DATABASE_URL=postgresql://finance:finance@localhost:5434/finance uv run pytest
docker rm -f ft-test-db
```

Tests are skipped if `TEST_DATABASE_URL` is unset.

### Running natively (without Docker)

If you'd rather run the bot on the host:
1. Have Postgres running somewhere (e.g. `docker compose up db`).
2. Set `DATABASE_URL` in `.env` to point at it.
3. Install deps: `uv sync` (or `pip install -r requirements.txt` in a venv).
4. `uv run python main.py`.

## Environment variables

| Variable | Required | Default | Notes |
|---|---|---|---|
| `BOT_TOKEN` | yes | — | Telegram bot token from BotFather |
| `DATABASE_URL` | yes | — | Postgres connection string (e.g. `postgresql://user:pass@host:5432/db`) |
| `DB_CONNECTION_STRING` | no | — | Alias for `DATABASE_URL` |
| `DEFAULT_CURRENCY` | no | `EUR` | |
| `DEFAULT_WEEKLY_REPORT_DAY` | no | `6` | 0=Mon … 6=Sun |
| `GEMINI_API_KEY` | for `/import` | — | Gemini Flash key used to read CSV/XLSX/PDF statements |
| `GEMINI_MODEL` | no | `gemini-3.6-flash` | |
| `PORT` | for Mini App | `8080` | HTTP port for the review Mini App and JSON API |
| `PUBLIC_BASE_URL` | for Mini App | Railway public domain | Public HTTPS origin Telegram opens (no trailing slash). Falls back to `https://$RAILWAY_PUBLIC_DOMAIN` |
| `TEST_DATABASE_URL` | tests only | — | Used by pytest; tests skip if unset |

## Deploy to Railway

The bot runs as a background worker that also serves the statement-review Mini App on `PORT`.

1. Push the repo to GitHub.
2. In Railway: **New Project → Deploy from GitHub repo**, pick this repo.
3. Add a Postgres database: **+ New → Database → Add PostgreSQL**. Railway injects `DATABASE_URL` into the service automatically.
4. In the bot service, set variables (Settings → Variables):
   - `BOT_TOKEN` — your Telegram token
   - `GEMINI_API_KEY` — for statement import
   - `PUBLIC_BASE_URL` — public HTTPS origin of this service (Telegram Mini App). On Railway, generating a public domain is enough; the bot uses `RAILWAY_PUBLIC_DOMAIN`.
   - (optional) `DEFAULT_CURRENCY`, `DEFAULT_WEEKLY_REPORT_DAY`, `GEMINI_MODEL`
5. Set the **Start Command** (Settings → Deploy):
   ```
   python main.py
   ```
6. Deploy. Check the logs to confirm the bot connected to Telegram.

### Updating
Push to the connected branch — Railway rebuilds and redeploys.

### Schema
Tables are created automatically on startup (`db.py` runs `CREATE TABLE IF NOT EXISTS …` and a few `ADD COLUMN IF NOT EXISTS` migrations).

### One instance only
Telegram allows a single long-polling consumer per bot token. Don't enable replicas / horizontal scaling for this service.

## PWA operator books (local)

The PWA is not what Railway runs. To copy this Telegram user's books onto a local PWA User, dump JSON and start the API with that file:

```bash
OPERATOR_TELEGRAM_USER_ID=… python -m finance_tracker.dump_books > operator-books.json
npm run dev --workspace=@finance-tracker/api
npm run dev --workspace=@finance-tracker/web
```

Set `OPERATOR_EMAIL` to the email that should receive the books and `OPERATOR_BOOKS_PATH` to `operator-books.json`. Other sign-ups stay empty. Do not commit `operator-books.json`.
