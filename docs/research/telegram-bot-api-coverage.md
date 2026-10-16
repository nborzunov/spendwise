# Telegram bot vs TypeScript API coverage

Which user-facing capabilities of the Python Telegram bot under `finance_tracker/` can a thin TypeScript/Deno bot in `packages/telegram-bot` (not created yet) already call through `packages/api`, and which still lack API support? The bot is assumed to be UI only: it must query the API and must not own domain logic or a database. Primary sources are the Python handlers and services, the Hono routes in `packages/api/src/app.ts`, and the domain types the API exposes.

## Coverage table

| Feature | Bot source | API source | Status | What is missing |
| --- | --- | --- | --- | --- |
| Identify User for API calls (Telegram id → session) | `finance_tracker/repositories.py:14-33` upserts/looks up by `telegram_user_id`; Mini App uses Telegram `initData` in `finance_tracker/webapp.py:102-111` and `finance_tracker/services/webapp_auth.py:21-52` | Email OTP + `session` cookie only: `packages/api/src/app.ts:83-111`, `packages/api/src/app.ts:271-273`; User is `{ id, email, timezone }` in `packages/domain/src/index.ts:1-5`; ADR: no Telegram Login (`docs/adr/0003-passwordless-web-auth.md:1-3`, `docs/adr/0002-pwa-only-hard-cutover.md:1-3`) | gap | No Telegram identity, Telegram Login, or bot-token auth that maps a chat to an API User |
| Onboarding wizard (`/start`: timezone → income mode → month income → categories) | `finance_tracker/bot.py:435-449`, `finance_tracker/bot.py:807-895` | Pieces exist separately (signup timezone, categories, incomes) but not as Telegram onboarding; see rows below | gap | No end-to-end profile setup keyed by Telegram user; blocked by identity gap above |
| Set timezone at first sign-in | `finance_tracker/bot.py:441-451`, `finance_tracker/bot.py:1183-1201` | `POST /auth/email/verify` accepts optional `timezone` once (`packages/api/src/app.ts:92-99`, `packages/api/src/auth.ts:45-59`) | ready | — (only at verify; later change is a separate row) |
| Change timezone later | `finance_tracker/bot.py:456-476`, `finance_tracker/bot.py:1389-1392`, `finance_tracker/bot.py:1183-1201` | No `PATCH /me` or timezone update route in `packages/api/src/app.ts:70-254` | gap | No endpoint to update `User.timezone` after signup |
| Income mode: fixed vs monthly confirmation | `finance_tracker/bot.py:479-497`, `finance_tracker/bot.py:1203-1235`; modes in `finance_tracker/domain.py:8-10`; stored via `finance_tracker/repositories.py:78-91` | Recurrent income `PUT/DELETE /recurrent-income` (`packages/api/src/app.ts:241-254`) and one-off `POST /incomes` (`packages/api/src/app.ts:223-227`); no income-mode setting | gap | No API field or route for income mode / monthly-confirmation preference |
| Set fixed or month Income amount | `finance_tracker/bot.py:500-520`, `finance_tracker/bot.py:936-961` | `PUT /recurrent-income` and `POST /incomes` (`packages/api/src/app.ts:223-247`); snapshot returns `incomes` / `recurrentIncome` (`packages/domain/src/index.ts:74-81`) | ready | Bot must map Python “fixed” → recurrent and “this month amount” → income or recurrent; shapes differ but endpoints exist |
| Create Expense Category with default Limit | `finance_tracker/bot.py:522-540`, `finance_tracker/bot.py:1651-1720` (non-saving types) | `POST /expense-categories` (`packages/api/src/app.ts:129-133`); domain `ExpenseCategory` (`packages/domain/src/index.ts:7-11`) | ready | — |
| Create Investment Category with default Target | `finance_tracker/bot.py:1690-1711` (`CategoryType.SAVING`); dump maps saving → investment (`finance_tracker/dump_books.py:19-23`) | `POST /investment-categories` (`packages/api/src/app.ts:141-145`); domain `InvestmentCategory` (`packages/domain/src/index.ts:13-17`) | ready | — |
| Mandatory vs optional Expense Category type | `finance_tracker/domain.py:13-16`; picker in `finance_tracker/bot.py:1577-1585`, `finance_tracker/bot.py:1684-1697` | Domain has only expense vs investment categories (`packages/domain/src/index.ts:7-17`); no mandatory/optional flag | gap | No API/domain field for mandatory vs optional |
| Edit category name / Limit / Target (incl. month override) | `finance_tracker/bot.py:542-561`, `finance_tracker/bot.py:1752-1917` | `PATCH /expense-categories/:id`, `PATCH /investment-categories/:id`, `PATCH /month-limits/:categoryId`, `PATCH /month-targets/:categoryId` (`packages/api/src/app.ts:135-173`) | ready | — |
| List categories | `finance_tracker/bot.py:563-583`, `finance_tracker/bot.py:1334-1347` | `GET /ledger` returns `categories` and `investmentCategories` (`packages/api/src/app.ts:121-127`, `packages/domain/src/index.ts:74-77`) | ready | — |
| Archive / unarchive category | `finance_tracker/bot.py:585-612`, `finance_tracker/bot.py:1413-1446`; `finance_tracker/repositories.py:204` | No archive field on categories (`packages/domain/src/index.ts:7-17`); no archive route in `packages/api/src/app.ts:129-151` | gap | No archive (or soft-delete) for categories |
| Add Expense or Investment (guided wizard) | `finance_tracker/bot.py:235-242`, `finance_tracker/bot.py:1919-2101`; saving vs spend distinguished by category type in reports (`finance_tracker/services/reports.py:207-238`) | `POST /expenses`, `POST /investments` (`packages/api/src/app.ts:187-209`); mutations return snapshot (`packages/api/src/app.ts:256-268`) | ready | Thin UI picks expense vs investment endpoint from category lists in the snapshot |
| Plain-text Expense entry (parse + auto-categorize) | `finance_tracker/bot.py:771-805`; parser/categorizer `finance_tracker/services/parser.py`, `finance_tracker/services/categorizer.py:13-51` | Persist via `POST /expenses` (`packages/api/src/app.ts:187-191`); no parse/categorize route | chrome | Parsing and name-matching stay in the Telegram UI; API only stores the chosen Expense |
| List this month’s Transactions | `finance_tracker/bot.py:614-631`, `finance_tracker/bot.py:1348-1360` | `GET /ledger` month-filtered `expenses`, `investments`, `incomes` (`packages/api/src/app.ts:121-127`, `packages/domain/src/index.ts:74-80`) | ready | — |
| Edit Expense / Investment | `finance_tracker/bot.py:633-673`, `finance_tracker/bot.py:2103-2315` | `PATCH /expenses/:id`, `PATCH /investments/:id` (`packages/api/src/app.ts:193-215`) | ready | — |
| Overspend feedback after posting an Expense | `finance_tracker/bot.py:790-805`, `finance_tracker/bot.py:2081-2100`; logic `finance_tracker/services/overspend.py:17-43` | Snapshot `limits[].overspend` after mutate (`packages/domain/src/index.ts:52-57`, `packages/domain/src/index.ts:547-553`; returned by `packages/api/src/app.ts:268`) | ready | First-cross-only memory (`overspend_states` in Python) is not in the API; UI can re-read `overspend` after each write |
| On-demand daily / monthly report | `finance_tracker/bot.py:675-704`, `finance_tracker/bot.py:1250-1283`; builders `finance_tracker/services/reports.py:106-179` | `GET /ledger` (optional `year`/`month` query) (`packages/api/src/app.ts:121-127`, `packages/api/src/app.ts:417-431`) exposes spend, Limits, Targets, Remainder, Cash | chrome | Report HTML/layout is Telegram presentation of the ledger snapshot |
| Past-month report picker | `finance_tracker/bot.py:1456-1482`, `finance_tracker/bot.py:1267-1278` | `GET /ledger?year=&month=` (`packages/api/src/app.ts:121-127`, `packages/api/src/app.ts:417-419`) | chrome | Month buttons and formatting only |
| Scheduled daily / month-end report push | `finance_tracker/bot.py:148`, `finance_tracker/bot.py:1040-1098`; send times `finance_tracker/services/scheduler.py:6-12` | Same ledger read as on-demand reports; no schedule route in `packages/api/src/app.ts` | chrome | Timer and `sendMessage` are bot-side; needs a working API session per User (see Auth) |
| Monthly income-confirmation nudge | `finance_tracker/bot.py:1079-1091` | No income-mode or “income missing for month” endpoint; incomes visible only inside `GET /ledger` | gap | No income-mode setting and no dedicated “prompt for this month’s income” capability |
| Currency preference | `finance_tracker/bot.py:905-917`, `finance_tracker/bot.py:1361-1367`; column `finance_tracker/db.py:15`; `finance_tracker/repositories.py:62-66` | `User` has no currency (`packages/domain/src/index.ts:1-5`); no currency route in `packages/api/src/app.ts` | gap | No User currency (or display-currency) API |
| Weekly report day setting | `finance_tracker/services/menu.py:45-49`; `finance_tracker/bot.py:1236-1248`; `finance_tracker/repositories.py:56-60` (weekly report UI hidden: `finance_tracker/services/menu.py:30`) | No weekly-report-day on User or API | gap | No weekly report day (or weekly report) API |
| Report send-time setting | `finance_tracker/bot.py:918-935`, `finance_tracker/bot.py:1382-1387`; `finance_tracker/repositories.py:68-76` | No report_hour/minute on User or API | gap | No per-User report schedule preference API (bot must not own a DB for it) |
| Statement import (file upload + Gemini propose batch) | `/import` and document handler `finance_tracker/bot.py:155`, `finance_tracker/bot.py:272-354`; `finance_tracker/services/import_service.py`; Gemini `finance_tracker/services/gemini_reader.py` | No import/batch routes in `packages/api/src/app.ts:70-254` | gap | No statement-read / import-batch API |
| Statement review Mini App + commit / link / dismiss | Review button `finance_tracker/bot.py:419-433`; routes `finance_tracker/webapp.py:86-99`, `finance_tracker/webapp.py:139-178` | Not present on TypeScript API | gap | No batch review/commit API (Python Mini App only today) |
| Cancel import batch | `finance_tracker/bot.py:1142-1158` | No import routes on TypeScript API | gap | No cancel-batch API |
| Debug reset: delete all User data | `finance_tracker/bot.py:1160-1177`, `finance_tracker/bot.py:1394-1405`; `finance_tracker/repositories.py:41-42` | No delete-user / wipe-books route in `packages/api/src/app.ts` | gap | No wipe-User / clear-books endpoint |
| Inline menus, `/menu`, `/help`, `/cancel`, BotCommand list, timezone pagination, error reply | `finance_tracker/services/menu.py:3-56`; `finance_tracker/bot.py:151-174`, `finance_tracker/bot.py:179-204`, `finance_tracker/bot.py:218-270`, `finance_tracker/bot.py:2317-2484` | N/A (presentation) | chrome | Telegram-only chrome |

## Migrate first

Features that are **ready** or **chrome** only (assuming Auth is solved separately so the bot can hold a session cookie):

- Set timezone at first sign-in (ready)
- Set fixed or month Income (ready)
- Create / edit / list Expense and Investment Categories and Limits/Targets (ready)
- Add / list / edit Expenses and Investments, including guided wizard chrome (ready + chrome)
- Plain-text Expense parse and auto-categorize in the UI (chrome) then `POST /expenses` (ready)
- Overspend feedback from ledger snapshot after writes (ready)
- On-demand and past-month reports formatted from `GET /ledger` (chrome)
- Scheduled daily / month-end pushes that re-read `GET /ledger` (chrome)
- Menus, help text, cancel, command list, timezone button pages, error replies (chrome)

## Blocked

Gaps (missing API capability only; no design proposals):

- **Identify User for API calls** — no Telegram→API identity or bot auth
- **Onboarding wizard** — no Telegram-keyed profile setup
- **Change timezone later** — no update-`User.timezone` endpoint
- **Income mode fixed vs confirmation** — no income-mode setting
- **Mandatory vs optional category type** — no such domain field
- **Archive / unarchive category** — no archive API
- **Monthly income-confirmation nudge** — depends on missing income mode
- **Currency preference** — no User currency API
- **Weekly report day** — no API field
- **Report send-time setting** — no schedule-preference API
- **Statement import** — no statement-read / import-batch API
- **Statement review Mini App + commit** — no batch review/commit API
- **Cancel import batch** — no cancel-batch API
- **Debug reset all data** — no wipe-User endpoint

## Auth

**Python bot today.** Every handler resolves the chat via Telegram’s `effective_user.id` / `from_user.id` and `Repository.upsert_user` / `get_user` on `telegram_user_id` (`finance_tracker/repositories.py:14-33`, e.g. `finance_tracker/bot.py:437-439`). There is no email sign-in in the bot. The statement Mini App authenticates with Telegram WebApp `initData` HMAC (`finance_tracker/services/webapp_auth.py:21-52`, `finance_tracker/webapp.py:102-111`).

**TypeScript API today.** Sign-in is email one-time code: `POST /auth/email/request` then `POST /auth/email/verify`, which sets an httpOnly `session` cookie (`packages/api/src/app.ts:83-111`). Subsequent routes load the User from that cookie only (`packages/api/src/app.ts:271-273`). Session payload is signed HMAC of `{ id, email, timezone, exp }` (`packages/api/src/auth.ts:120-154`). ADRs record passwordless web auth and explicitly **no Telegram Login** (`docs/adr/0003-passwordless-web-auth.md:1-3`, `docs/adr/0002-pwa-only-hard-cutover.md:1-3`).

**Can a Telegram bot call the API today?** Mechanically yes: an HTTP client can complete email OTP, store the `Set-Cookie: session=…` value, and send `Cookie: session=…` on `GET /ledger` and mutate routes the same way the PWA tests do (`packages/api/src/app.test.ts:23-37`, `packages/api/src/app.ts:100-106`). There is no `Authorization` bearer alternative in `packages/api/src/app.ts`. There is no way for the bot to know which email belongs to a Telegram chat, and no API to link `telegram_user_id` to a User. Until that identity gap is closed, a thin bot cannot securely act as the chat’s User.

## Appendix: Python that is not the bot

Porting only the Telegram UI does not remove Python. Still outside a thin `packages/telegram-bot`:

- **Postgres schema and repository** — `finance_tracker/db.py`, `finance_tracker/repositories.py`
- **Statement Mini App HTTP + static UI** — `finance_tracker/webapp.py`, `finance_tracker/web/static/import.html`, `finance_tracker/services/webapp_auth.py`
- **Import / Gemini / statement file pipeline** — `finance_tracker/services/import_service.py`, `finance_tracker/services/gemini_reader.py`, `finance_tracker/services/statement_reader.py`, `finance_tracker/services/statement_files.py`
- **Operator books dump for PWA** — `finance_tracker/dump_books.py` (see `README.md:109-119`)
- **Domain/services still used by the bot but not migrated** — `finance_tracker/domain.py`, `finance_tracker/services/reports.py`, `finance_tracker/services/overspend.py`, `finance_tracker/services/savings.py`, `finance_tracker/services/setup.py`, `finance_tracker/services/parser.py`, `finance_tracker/services/categorizer.py`, `finance_tracker/services/scheduler.py`, `finance_tracker/services/menu.py`, `finance_tracker/config.py`
- **Process entry / deploy story** — README still describes `python main.py` and Docker `bot` (`README.md:1-28`, `README.md:84-97`)

The TypeScript ledger and API (`packages/domain`, `packages/api`) are the intended long-term home for books (`docs/adr/0004-shared-typescript-domain.md:1-3`); the gaps above are what still keep bot-equivalent product behavior on Python or unimplemented.
