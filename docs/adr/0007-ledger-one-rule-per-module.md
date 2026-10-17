# One rule per module

The domain package was one file, so a reader could not see where one rule ended. Each module now states one rule. Commands are API use cases that read and write only the rows they need through a database service. Postgres is the only copy while the app is running.

The domain package keeps pure functions over Books, Month math (`viewMonth`), and a pure `composeMonthView` helper so clients can assemble a local Month view from entity GETs plus summary. There is no HTTP snapshot contract (`GET /ledger` is gone). The web reads through TanStack Query entity/summary keys; Telegram may compose a bot-local Month view. Offline writes are out of scope (see ADR 0005).

A Category kind change still sequences across modules: update the Category, move its Transactions, then move that Category's Month amounts.
