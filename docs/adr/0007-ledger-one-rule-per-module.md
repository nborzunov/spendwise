# One rule per module

The domain package was one file, so a reader could not see where one rule ended. Each module now states one rule. Commands are API use cases that read and write only the rows they need through a database service. Postgres is the only copy while the app is running. The domain package keeps pure functions and the screen-read Books/snapshot shape; the in-memory ledger is gone. A Category kind change still sequences across modules: update the Category, move its Transactions, then move that Category's Month amounts.
