---
title: Statement import via Telegram and Mini App
labels:
  - ready-for-agent
---

# Statement import via Telegram and Mini App

## Problem Statement

I already log expenses in Telegram (`30 Groceries`) and keep category plans there. At the end of a month I have a bank CSV or PDF, but typing every card line is slow, and I often forget some spend. I cannot trust “import everything after my last logged date” because amounts are sometimes rounded and dates are sometimes a day late. I want the tracker to read the statement, propose rows against my existing categories, and let me check, uncheck, and edit before anything is written. I do not want ChatGPT as a second app, and I do not want to rebuild the whole bot as a website.

## Solution

I start an import from Telegram (menu or `/import`). The bot asks me to send a CSV or PDF in that chat. A model (Gemini Flash) turns the file into a list of statement lines. I open a Mini App table: every line is visible; I check the ones to add as expenses, uncheck the rest, and tap a row to edit category, amount, date, or description. Credits, salary, and transfers start unchecked. Possible matches to expenses I already typed are hints only — I must link or dismiss them before bulk approve includes that row. Approve writes Transactions the same way a manual save does (including overspend alerts). Daily `30 Groceries` and reports stay in Telegram. The Mini App is not used for file upload or for asking “how much did I spend.”

## User Stories

1. As a tracker user, I want to start a statement import from the Transactions menu, so that I do not have to remember a hidden gesture.
2. As a tracker user, I want to start the same import with `/import`, so that I can do it from the command list.
3. As a tracker user, I want the bot to ask me to send a CSV or PDF after I start import, so that I know when to attach the file.
4. As a tracker user, I want a file I send without that prompt to be ignored as an import, so that a random PDF does not call Gemini or change my books.
5. As a tracker user, I want `/cancel` (and the existing cancel-pending control) to abort “waiting for a statement file,” so that I can go back to logging expenses.
6. As a tracker user, I want to attach a CSV after the prompt, so that app exports can be imported.
7. As a tracker user, I want to attach a PDF after the prompt, so that banks that only give PDFs still work.
8. As a tracker user, I want the Mini App in v1 to have no file picker, so that there is one obvious place to drop the statement (the chat that asked for it).
9. As a tracker user, I want a clear error if the file is not CSV or PDF, so that I know to export a different format.
10. As a tracker user, I want a clear error if the file is larger than Telegram will give the bot, so that I am not left waiting forever.
11. As a tracker user who has not finished setup (timezone, income mode, month income, at least one Category), I want import refused until setup is done, so that proposed rows have categories to land in.
12. As a tracker user, I want a “reading statement” message while Gemini runs, so that I know a PDF may take a minute.
13. As a tracker user, I want to still send `30 Groceries` in the same chat while a file is being read, so that import does not freeze daily capture.
14. As a tracker user, I want Gemini Flash to turn both CSV and PDF into the same kind of proposed lines, so that I do not care which bank produced the file.
15. As a tracker user, I want every line from the statement to appear in the review table, so that I can see salary and transfers were not silently dropped.
16. As a tracker user, I want each proposed expense to get a suggested Category chosen only from my non-archived Categories, so that the model cannot invent a new Category.
17. As a tracker user, I want category aliases and my existing names to remain available to that suggestion, so that merchants I have seen before can still map.
18. As a tracker user, I want credits, salary, and account transfers to show as “not an expense” and start unchecked, so that they do not become Transactions by default.
19. As a tracker user, I want my Income settings and monthly income records to stay unchanged by import, so that salary on a statement does not fight the existing income model.
20. As a tracker user, I want a checkbox per row meaning “add as a Transaction,” so that I can include or skip any line.
21. As a tracker user, I want new outgoing card spend to start checked, so that the default monthly ritual is “uncheck the few I do not want,” not check fifty boxes.
22. As a tracker user, I want to tap a row and edit Category, amount, date, and description before approve, so that Gemini mistakes are fixable.
23. As a tracker user, I want the raw statement snippet visible on a row, so that I can catch amount-vs-balance or booking-vs-value-date mixups.
24. As a tracker user, I want possible matches to existing Transactions suggested when the date is within one day and the amount is within one euro, so that rounded or next-day manual logs can be linked instead of double-booked.
25. As a tracker user, I want those matches never applied automatically, so that two similar coffees are not merged without me.
26. As a tracker user, I want to tap “that is this one” to link a statement line to an existing Transaction, so that approve does not create a second expense.
27. As a tracker user, I want to tap “not a duplicate” so that a weak hint does not block me from adding a real new expense.
28. As a tracker user, I want bulk approve to skip rows that still have an unreviewed match hint, so that I cannot accidentally double-book a whole month.
29. As a tracker user, I want bulk approve to skip unchecked rows, so that salary stays out unless I explicitly check it.
30. As a tracker user, I want checking a credit or transfer to still refuse creating a Transaction unless it can be stored as a positive expense amount under the existing Transaction rules, so that the ledger is not given negative amounts.
31. As a tracker user, I want Approve to create Transactions only for checked, eligible, decided rows, so that nothing is written from parse alone.
32. As a tracker user, I want created Transactions to use the same overspend evaluation as a manual save, so that crossing a Category planned amount still alerts me.
33. As a tracker user, I want imported expenses to show up in daily, monthly, and transaction lists like any other Transaction, so that reports stay the single source of truth.
34. As a tracker user, I want a Telegram summary after parse (how many new, how many need a decision, how many not-expenses) and a button to open the Mini App, so that I know what I am about to review.
35. As a tracker user, I want to cancel the whole import from that summary, so that a bad parse never reaches the table.
36. As a tracker user, I want the proposal batch to survive a bot restart while I am reviewing, so that Railway deploys do not wipe an unpaid review.
37. As a tracker user, I want to close the Mini App and reopen Review on the same batch, so that I can finish later.
38. As a tracker user, I want leftover undecided rows to remain in the batch after a partial approve, so that I can finish them without re-uploading.
39. As a tracker user, I want a later statement that repeats a bank transaction id I already approved to show as already booked and start unchecked, so that the second month is less tapping than the first.
40. As a tracker user, I want the first import against messy manual history not to use “last Transaction date” as a start cursor, so that forgotten spend on the statement still appears as new.
41. As a tracker user, I want at most a small number of statement files processed per user per day (on the order of five), so that an open bot cannot burn the Gemini key.
42. As a tracker user over that cap, I want a “try tomorrow” message and no Gemini call, so that my existing Transactions are untouched.
43. As any Telegram user who finds the bot, I want my own Users row and my own import batches, so that I never see another person’s Transactions.
44. As a tracker user, I want the Mini App to prove I am the Telegram user who owns the batch, so that a leaked review URL is not enough.
45. As a tracker user, I want `/help` and the Transactions menu to mention import, so that I can discover the flow.
46. As a tracker user, I want an unreadable or empty statement to fail with a message and no Transactions created, so that I can retry with another export.
47. As a tracker user, I want only one active “waiting for file” or in-progress parse at a time, so that two PDFs do not race.
48. As a tracker user, I want Gemini not to create or rename Categories during import, so that my plan structure stays mine.
49. As an operator, I want the Gemini key in this app’s environment as `GEMINI_API_KEY` (same secret I already use elsewhere, not committed), so that finance-tracker stays a separate deploy.
50. As an operator, I want the Mini App served over public HTTPS next to the existing bot without a second Telegram long-poll consumer, so that updates are not stolen.
51. As a tracker user, I do not want to answer spending questions via Gemini in v1, so that import ships without a second chat agent.
52. As a tracker user, I do not want to upload the statement inside ChatGPT or Claude, so that Telegram remains the door.

## Implementation Decisions

- Keep Telegram as the capture adapter: commands, menus, free-text expenses, reports, overspend messages, import prompt, document receive, and the “Review” Web App button. Do not replace daily logging with the Mini App.
- Add one application service for statement import (propose a batch from a file; apply checkbox/edit/link decisions; commit). Telegram and the Mini App HTTP API are adapters over that service. Do not put Gemini or Telegram types inside the Transaction repository.
- Statement reading goes through a narrow port (bytes + filename + mime in, list of normalized statement lines out). The production adapter calls Gemini Flash with the same prompt/schema for CSV and PDF. Tests inject a fake reader. No per-bank CSV column maps in v1.
- Category suggestion is a second step on each expense-like line: choose among the user’s non-archived Categories only (existing alias + name overlap may run first; Gemini may rank among that list). Never insert a Category during import.
- Persist import batches and import lines in Postgres (not only process memory) once a file has been read. Waiting-for-file after `/import` may follow the existing in-memory pending-wizard pattern; if that state is lost, a stray document must still not import.
- New durable fields on a batch: owning user, source filename, status (processing / ready / cancelled / completed), timestamps. New fields on a line: booking date, signed or directed amount, merchant/description, raw snippet, optional bank transaction id, suggested Category, included flag, match state (none / suggested / linked / dismissed) and optional linked Transaction, user-edited amount/date/description/Category.
- Transaction writes on commit go through the existing create-Transaction path (positive amount, required Category, description, raw text). After each created expense, run the existing overspend evaluation for that Category and month. Do not add income rows from the statement.
- Matching for “possible duplicate”: among that user’s existing Transactions, date within ±1 calendar day and amount within €1 (user currency is EUR by default). Suggestions never auto-link. A stored bank transaction id that already sits on a Transaction from a previous commit may default the new line to excluded “already booked” without a fuzzy hint.
- Mini App: Telegram Web App opened from the review button. Table with include checkbox, inline/edit of Category, amount, date, description, match actions, bulk approve of eligible checked rows, approve-one. No statement file input in the Web App in v1.
- Mini App backend: HTTPS JSON API scoped by Telegram `initData` HMAC (bot token) to the User. The API loads and updates that user’s batch only. Do not use `telegram_user_id` in the URL as the only auth.
- Deploy: this worker today has no HTTP server. Add HTTPS for the Mini App and API without starting a second `getUpdates` loop (same process serving HTTP while polling, or one webhook on the new HTTP server — pick one consumer).
- Config: `GEMINI_API_KEY` required for import; Gemini Flash for extract and for category suggestion. Daily cap: five successful Gemini file reads per User per local calendar day (user timezone if set, otherwise UTC). Cap counts reads, not review taps.
- Telegram document handler is active for import only while the user is in “awaiting statement file.” Mime/filename from the Document object; download via Bot API; reject over the Bot API 20 MB download limit.
- The bot stays open to any Telegram user (own data only). No extra Mini App password.
- Do not use last Transaction date as an import window. The file contents are the window.

## Testing Decisions

**Seam (one primary):** the statement import application service. Tests call propose (with a fake statement reader) and commit (checkboxes, edits, link/dismiss) against a real Postgres User/Category/Transaction fixture, then assert Transactions, overspend flags, batch line states, and cap behavior. They do not start Telegram polling, do not call Gemini, and do not render the Mini App.

**What “good” means:** only observable behavior — which Transactions exist, amounts/dates/categories, which lines are included, whether overspend first-crossed fired, whether a second propose with the same bank id stays excluded, whether a sixth file in a day is rejected before the reader is invoked.

**Do not test:** prompt wording inside Gemini, pixel layout of the Mini App, python-telegram-bot handler registration details, HMAC implementation beyond “wrong initData cannot commit another user’s batch” if a thin HTTP test is added later.

**Modules under test:** the import application service (and matching/cap helpers if they live there). Fake statement reader is test infrastructure, not production.

**Prior art:** parser tests are pure functions; overspend, reports, savings, and setup-gate tests use `TEST_DATABASE_URL`, `init_db`, truncated tables, and `seeded_user` with Categories `housing` / `food` / `clothes`. Import tests should follow that DB-backed service style, not the parser-only style, because commit mutates Transactions.

**New seam allowed only if needed:** a protocol for “statement reader” so Gemini stays out of the service tests. That is still one product seam (import), not a second feature.

## Out of Scope

- Natural-language questions in Telegram (“how much on food”).
- ChatGPT, Claude, or MCP as a client; Open Banking / AIS.
- Mini App file upload; photos of paper statements.
- Per-bank deterministic CSV maps; OFX/camt.053/MT940-specific parsers (the model may still emit rows if the file is attached as CSV/PDF).
- Auto-linking fuzzy matches; using last logged date as import start.
- Changing Income into Transactions; negative Transaction amounts; creating Categories from the statement.
- Replacing command/menu capture with a full Mini App product.
- Allowlisting Telegram users; extra Mini App login.
- Local-only models; vendors other than Gemini for v1.

## Further Notes

Grilling locked hybrid Telegram + Mini App, propose-only with check/uncheck/edit, Gemini Flash for CSV and PDF extract plus category suggestion, non-expense lines visible and unchecked by default, chat-only file drop after an explicit import prompt, match hints ±1 day and ±€1 never auto-linked, open bot with a per-user daily Gemini cap, `GEMINI_API_KEY` in this app’s env. Background research on chat surfaces and formats lives under `docs/research/`; v1 intentionally uses a universal model reader instead of that note’s “CSV column maps first” recommendation.

GitHub CLI was not available when this spec was filed; the tracker copy is this markdown issue with label `ready-for-agent`. Create the same issue on `nborzunov/spendwise-bot` and apply that label when `gh` is available.
