# Personal finance tracker

## Purpose and scope

A personal finance ledger with web and Telegram clients sharing the same books.

## Current working state

Owner-confirmed portfolio state: **Paused** (2026-11-18). Management documentation is published in an open draft PR; application main remains unchanged. [Project board](https://github.com/users/nborzunov/projects/9) has Backlog, Ready, In progress, Blocked, Done and a Phase field. Application phase remains unconfirmed. The application snapshot below describes the checkout before the management commit.

Before this setup, the checkout was on `manual-bugfixes` at `eab1ad4`. There are 22 pre-existing modified tracked files spanning domain features, API persistence/routes, and web state/components, plus untracked `packages/web/.vitest/` files. These changes are untested in this setup session; do not treat them as deployed or include them in a management-only commit. No application tests or builds were run for this documentation-only setup.

## Current phase and iteration

Current development phase: unconfirmed. Current management setup iteration: [Make project switching reliable](https://github.com/nborzunov/spendwise-bot/milestone/7); [iteration review](https://github.com/nborzunov/spendwise-bot/issues/61). Application iteration remains unconfirmed. GitHub CLI verified repository access on 2026-11-18; Projects access is verified; open issues were imported and the handoff-review issue is Ready. Auto-add (is:issue is:open), initial Backlog, and closed-to-Done workflows are enabled and behavior-verified on 2026-11-18; see [automation verification](https://github.com/nborzunov/spendwise-bot/issues/63). Existing application milestones and issues are preserved.

## Where to resume

Next issue: [Review the project handoff and choose the next development outcome](https://github.com/nborzunov/spendwise-bot/issues/60). Review the documentation PR and current working tree, then reconcile existing issues and roadmap before selecting application work. This issue is Ready on the linked project board. For Paused projects, this is the resume action when the owner restarts work.

Relevant files: `packages/domain/src/features.ts`, `packages/api/src/features.ts`, `packages/api/src/ledger-routes.ts`, `packages/api/src/postgres-store.ts`, `packages/web/src/components/MonthPage.svelte`, `packages/web/src/components/SettingsPage.svelte`, `packages/web/src/lib/`.

Unresolved questions: Which application development phase and outcome iteration should follow the handoff review? Board automation is verified; evidence: [automation verification](https://github.com/nborzunov/spendwise-bot/issues/63).

## Important decisions

Preserve the ledger vocabulary below. The API requires durable PostgreSQL and does not fall back to memory. Tests require a separate database. Follow the existing ADRs and developer workflow in `docs/agents/`. Repository issues hold task checklists; this file is a handoff. See [management conventions](docs/project-management.md).

## Local run and checks

Follow `README.md` for `.env` values. Start development PostgreSQL with `docker compose up -d db`, then `make dev`; run `make bot` separately if needed. Checks: `make lint`, `make typecheck`, `make build`. Start the isolated test database with `docker compose up -d db-test`, then `make test` / `make test-e2e`; never point test commands at personal ledger data. Run/test commands were read from repository files. The commit hook ran `npm run lint`: exit 0, four warnings and two informational findings, no fixes applied. Tests and builds were not run.

## Deployment and infrastructure

[Railway project](https://railway.com/project/77869741-88a4-40fc-af47-3a834c843bca); [assigned website](https://spendwise-web-production-6391.up.railway.app). The service source is explicitly `nborzunov/spendwise-bot` on `main`, verified through Railway on 2026-11-18. Railway reports the web and bot deployments as SUCCESS, both created 2026-10-17. The bot/API service also has the assigned domain https://spendwise-bot-production-fc51.up.railway.app (port 8080). These establish source mapping, assigned domain, and reported deployment state; live page availability and application behavior were not verified (the web reader could not access the website).

## Last reviewed

2026-11-18 — GitHub CLI authenticates as nborzunov and reads this private repository. Open issues, labels, all milestones, default branch (main), and discussion setting (disabled) inspected. Management setup milestone and review created; application development phase remains unconfirmed. Projects access works, all open issues are imported, and the next handoff-review issue is Ready. Portfolio state is owner-confirmed above. Built-in auto-add, initial Backlog, and closed-to-Done are enabled and verified; evidence: [automation verification](https://github.com/nborzunov/spendwise-bot/issues/63). The existing pre-push hook started the isolated local db-test container and passed domain, API (131), bot (20), and web (85) tests against the dirty checkout, not the publication branch application snapshot. Lint passed with four warnings and two informational findings, no fixes; existing Svelte warnings remain. No builds or live behavior checks ran locally in this continuation. Railway evidence above is from the earlier review. Earlier statements that no tests ran describe the original setup, before this hook.

A personal ledger: each person records money movements, compares living spend to monthly Limits, compares investing to monthly Targets, and sees Cash at Month boundaries.

## Language

**User**:
A person who owns their own books. Their calendar Month uses their timezone.
_Avoid_: Telegram user, account

**Income**:
A Transaction that records money received. It may repeat on a schedule at the same amount. It does not belong to a Category.
_Avoid_: income setting, monthly_incomes, income category

**Category**:
A named grouping of either Expenses or Investments. An Expense Category has a default Limit; an Investment Category has a default Target. A Category is one kind or the other, not both. Income is not grouped here.
_Avoid_: envelope, budget, assigned money, income category

**Archived Category**:
A Category the User has put aside. It leaves Months it has no Transactions in, and it is not offered when adding a Transaction. Its name stays reserved. It can be brought back from Settings, or from a Month that still holds its Transactions, where the name is struck through.
_Avoid_: delete, hide, disable

**Limit**:
The amount of Expense a User is comfortable posting to an Expense Category in one Month. Each Month holds its own copy, taken from the Category default when that Month is first used. Exceeding it is overspend. It is not cash sitting in the Category.
_Avoid_: assigned money, envelope, budget, planned_amount, target

**Target**:
The amount of Investment a User is encouraged to post to an Investment Category in one Month. Each Month holds its own copy, taken from the Category default when that Month is first used. Zero is fine; meeting or exceeding it is success, not overspend.
_Avoid_: limit, goal, assigned money

**Expense**:
A Transaction that spends money on living costs. It belongs to a Category and counts against that Category’s Limit.
_Avoid_: purchase

**Investment**:
A Transaction that buys an asset (crypto, ETFs, and the like). It belongs to an Investment Category and counts toward that Category’s Target. It is not an Expense.
_Avoid_: saving, savings

**Month**:
The calendar month for which Limits, Targets, Remainder, Opening, and Closing are computed.
_Avoid_: period, envelope month

**Cash**:
The stock of money on hand. Increased by Income, decreased by Expense and Investment. Not net worth: assets are not valued.
_Avoid_: account, main account, bank balance

**Opening**:
Cash at the start of a Month. The User's first Opening is Cash on that Month's first day, or 0 if they skip it. Every later Opening is the previous Month's Closing.
_Avoid_: starting balance, account balance

**Closing**:
Cash at the end of a Month. Equal to Opening plus Remainder.
_Avoid_: ending balance, account balance

**Remainder**:
Income for a month minus Expenses minus Investments. It is not a Transaction. It is the change in Cash across the Month.
_Avoid_: savings, monthly_savings (the old formula subtracted only Expenses)

**Transaction**:
A dated money movement in a User’s books. Income, Expense, and Investment are Transactions.
_Avoid_: posting, entry

**Feature**:
A named optional capability that is on by default. The User can turn it off or change its options. Features ship with the app. User, Expense, Expense Category, and Month are always on and are not Features.
_Avoid_: plugin, marketplace, core plugin
