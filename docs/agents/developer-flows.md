# Developer flows

This repo is **spendwise-bot** (GitHub: `nborzunov/spendwise-bot`). Fresh chat per skill unless you are continuing the same grilling session.

Commands (`/implement`, `/grill-me`, …) are skills in `.cursor/skills/`. `slovely-spec/` is this repo’s ADRs and agent notes (the skill kit uses that folder name).

## Research

`/research` — a background agent reads primary sources and writes a Markdown note under `docs/research/`. Optional. Do it when you need facts before deciding, not as a substitute for grilling.

## Planning

1. `/grill-me` — interview only, until you share an understanding.
2. `/grill-with-docs` — the same interview, and it updates `CONTEXT.md` / ADRs as terms and decisions lock. Use this when the glossary or an ADR should change.

Then pick a publish step:

| Skill | Publishes | Use when |
| --- | --- | --- |
| `/to-tickets` | One GitHub issue per vertical slice, with blockers, labelled `ready-for-agent` | Default. One slice per issue; `/implement` those issues one at a time. |
| `/to-spec` | **One** spec/PRD issue (problem, stories, decisions, testing) | You want a durable parent spec. You can `/implement` that issue as one large PR, or `/to-tickets` against it first. |

`/implement` accepts either a spec issue or a slice issue. A large PR from `/to-spec` is allowed; it is slower to review and mixes seams. Prefer `/to-tickets` when you want small PRs.

`/to-tickets` will quiz you on granularity and blockers, then create the issues. Work the frontier (no open blockers, `ready-for-agent`).

## Implementation

Fresh chat per issue.

1. `/implement` issue `#N` — TDD at seams you already confirmed. During the loop, run only the file you expect to go red then green.
2. Once before the PR: typecheck, Playwright for the essential flow, full suite.
3. PR with `Fixes #<n>` and three click-path bullets. Do not merge.
4. Start the PWA (`http://127.0.0.1:5173/`).
5. `/review-bugbot` — required. Fix real findings.
6. You review and merge.

`/code-review` (standards + spec) is **opt-in**: attach it when you want that pass. Not part of the default loop.

Tracker CLI: `issue-tracker.md`. Start-of-chat protocol: `.cursor/rules/implement-brief.mdc`. Loop: `.cursor/rules/ticket-loop.mdc`.
