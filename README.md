# Spendwise

A personal finance tracker with a shared ledger across a web application and Telegram bot. Record and organize finances through either interface without maintaining separate books.

## Features

- Record income and expenses, organize transactions into categories and review monthly spending.
- Set and track monthly category limits and targets.
- Access the same books from the web app and Telegram.
- Sign in with an email one-time code and link a Telegram chat to the account.

## Architecture

Spendwise separates the ledger's business rules from transport and persistence. The pure TypeScript domain package owns the financial model; the Deno API stores each user's books in PostgreSQL. The Svelte web application and Telegram bot are clients of the same API.

| Package | Responsibility |
| --- | --- |
| [domain](packages/domain) | Ledger model and business rules |
| [api](packages/api) | Authentication, persistence and HTTP API |
| [web](packages/web) | Svelte progressive web application |
| [telegram-bot](packages/telegram-bot) | Telegram interface |

**Stack:** TypeScript, Deno, Svelte, TanStack Query, PostgreSQL, Docker Compose, Vitest and Playwright.

## Local development

Requirements: Node.js 22 or later, Deno, npm, Docker with Compose, and Make.

Install dependencies with `npm ci` from the repository root, then:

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

Open `architecture-report/index.html`. CI regenerates the same folder on every pull request and every push to `main`, uploads it as the `architecture-report` workflow artifact, and posts (or updates) a sticky pull-request comment with the full finding lists (dependency-cruiser, knip, jscpd) to make architectural findings visible during review.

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

## License

[MIT](LICENSE)
