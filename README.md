# Finance tracker

A personal ledger with two clients: a web app and a Telegram chat. Both use the same books. Sign-in is an email one-time code. Telegram opens that page, links the chat, and returns to the conversation.

The domain package is the ledger. The API serves it and stores each User's books. The web app and the Telegram bot are clients of that API.

## Local development

1. Copy `.env.example` to `.env` and set `BOT_TOKEN`, `BOT_CREDENTIAL`, `SESSION_SECRET`, and `DATABASE_URL`.
2. Start the durable ledger database: `docker compose up -d db` (port 5433). The API requires `DATABASE_URL` and will not fall back to memory.
3. Start the API and the web app:

```bash
make dev
```

The web app is at `http://127.0.0.1:5173/`. Sign-in codes print on the API console unless Resend is configured. `make` lists other targets (`stop`, `lint`, `typecheck`, `build`, `test`, `test-e2e`, `architecture-report`, `bot`).

4. Start the Telegram bot in another terminal:

```bash
make bot
```

`WEB_ORIGIN` is the page the sign-in button opens. `API_ORIGIN` is the ledger the bot calls. `BOT_CREDENTIAL` must match on the API and the bot.

## Tests

Tests use a separate Postgres (`docker compose up -d db-test`, port 5434) via `TEST_DATABASE_URL`. That database is wiped between cases and must not be your personal ledger volume.

```bash
make test
make test-e2e
```

## Architecture report

Rebuild a static dashboard of the package import map, unused-code hints, and copy-paste clones:

```bash
npm run architecture-report
```

Open `architecture-report/index.html`. CI regenerates the same folder on every pull request and every push to `main`, uploads it as the `architecture-report` workflow artifact, and posts (or updates) a sticky pull-request comment with the full finding lists (dependency-cruiser, knip, jscpd) so an agent or reviewer can fix them from the Conversation tab.

## Environment variables

| Variable | Required | Default | Notes |
|---|---|---|---|
| `BOT_TOKEN` | production, and to link a chat | — | Telegram bot token. Verifies the sign-in payload. |
| `BOT_CREDENTIAL` | production, and for the bot | — | Shared secret. The bot sends it with the Telegram id. |
| `SESSION_SECRET` | production | dev default locally | Signs the web session cookie. |
| `DATABASE_URL` | yes (API) | — | Postgres for users, books, and chat links. |
| `TEST_DATABASE_URL` | tests / e2e | — | Separate Postgres wiped by the test harness (`db-test` on 5434 locally). |
| `RESEND_API_KEY` | production | — | Sends the email code. |
| `MAIL_FROM` | production | — | From address for that code. |
| `APP_ORIGIN` | no | — | CORS origin for the web app. |
| `WEB_ORIGIN` | bot | `http://127.0.0.1:5173/` | Sign-in page the chat button opens. |
| `API_ORIGIN` | bot | `http://127.0.0.1:3000` | Ledger API the bot calls. |
| `PORT` | no | `3000` | API port. |
| `OPERATOR_EMAIL` | no | — | Email that receives a one-time books copy. |
| `OPERATOR_BOOKS_PATH` | no | — | JSON file copied onto that User at first sign-in. |
