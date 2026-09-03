# Shared TypeScript domain package

The ledger lives in a pure TypeScript `domain` package with no HTTP, UI, or database. The API and the PWA both import it so Remainder, Limits, Targets, and Cash are tested and executed in one place. Postgres remains the source of truth while online; Python is only a one-shot migration script.
