---
name: implement
description: "Implement a piece of work based on a spec or set of tickets."
disable-model-invocation: true
---

Implement the work described by the user in the spec or tickets.

Use /tdd at seams the user already confirmed. No tests on unconfirmed seams.

During the red-green loop, run only the file you expect to go red then green. Do not rerun typecheck, the full suite, or Playwright after every edit.

Once, before the PR: typecheck, Playwright for the essential user-visible flow, then the full suite.

Do not run /code-review unless the operator asks. After the PR: start the local app, then /review-bugbot.

Follow `.cursor/rules/ticket-loop.mdc`. Commit on a branch, PR with `Fixes #<n>`.
