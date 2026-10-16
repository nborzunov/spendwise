# Finance tracker

A personal ledger with two clients: a web app and a Telegram chat. Both use the same books. Sign-in is an email one-time code. Telegram opens that page, links the chat, and returns to the conversation.

The domain package is the ledger. The API serves it and stores each User's books. The web app and the Telegram bot are clients of that API.

## Local development

1. Copy `.env.example` to `.env` and set `BOT_TOKEN`, `BOT_CREDENTIAL`, and `SESSION_SECRET`.
2. Start Postgres if you want a saved ledger (`docker compose up db`). Without `DATABASE_URL`, the API keeps books in memory.
3. Start the API and the web app:

```bash
npm run dev:api
npm run dev --workspace=@finance-tracker/web
```

The web app is at `http://127.0.0.1:5173/`. Sign-in codes print on the API console unless Resend is configured.

4. Start the Telegram bot in another terminal:

```bash
npm run dev:bot
```

`WEB_ORIGIN` is the page the sign-in button opens. `API_ORIGIN` is the ledger the bot calls. `BOT_CREDENTIAL` must match on the API and the bot.

## Tests

```bash
npm test
npm run test:e2e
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
| `DATABASE_URL` | production | memory store locally | Postgres for users, books, and chat links. |
| `RESEND_API_KEY` | production | — | Sends the email code. |
| `MAIL_FROM` | production | — | From address for that code. |
| `APP_ORIGIN` | no | — | CORS origin for the web app. |
| `WEB_ORIGIN` | bot | `http://127.0.0.1:5173/` | Sign-in page the chat button opens. |
| `API_ORIGIN` | bot | `http://127.0.0.1:3000` | Ledger API the bot calls. |
| `PORT` | no | `3000` | API port. |
| `OPERATOR_EMAIL` | no | — | Email that receives a one-time books copy. |
| `OPERATOR_BOOKS_PATH` | no | — | JSON file copied onto that User at first sign-in. |
