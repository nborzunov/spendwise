# Personal finance tracker

The product is an installable PWA. Sign in with an email one-time code. There is no Telegram UI.

## Local development

```bash
npm install
npm run dev --workspace=@finance-tracker/api
npm run dev --workspace=@finance-tracker/web
```

Open `http://127.0.0.1:5173/`. Sign-in codes print on the API console unless `RESEND_API_KEY` and `MAIL_FROM` are set.

## Operator books (one-time)

The only existing books are the operator’s. Dump them from the old Postgres, then point the API at that file and the operator email. Other sign-ups stay empty. There is no in-app import wizard.

```bash
docker compose up db -d
OPERATOR_TELEGRAM_USER_ID=… python -m finance_tracker.dump_books > operator-books.json
```

Then set `OPERATOR_EMAIL` and `OPERATOR_BOOKS_PATH` when starting the API.

## Tests

```bash
npm test
npm run test:e2e
```

Python dump tests need Postgres:

```bash
TEST_DATABASE_URL=postgresql://finance:finance@localhost:5433/finance pytest tests/test_dump_books.py
```

## Environment variables

| Variable | Required | Default | Notes |
|---|---|---|---|
| `OPERATOR_EMAIL` | for cutover | — | PWA User who receives the dumped books |
| `OPERATOR_BOOKS_PATH` | for cutover | — | JSON from `python -m finance_tracker.dump_books` |
| `OPERATOR_BOOKS` | e2e / tests | — | Same JSON inline (overrides the file) |
| `OPERATOR_TELEGRAM_USER_ID` | dump | — | Old bot user to dump; omit if the database has exactly one user |
| `DATABASE_URL` | dump | — | Old bot Postgres |
| `SESSION_SECRET` | production | — | Signs PWA sessions |
| `RESEND_API_KEY` | production mail | — | With `MAIL_FROM` |
| `MAIL_FROM` | production mail | — | |
| `APP_ORIGIN` | CORS | — | PWA origin, e.g. `http://127.0.0.1:5173` |
| `PORT` | API | `3000` | |

The Telegram bot is retired. `python main.py` exits and does not poll Telegram.
