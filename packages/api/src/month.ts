import { type LedgerSnapshot, type Month, viewMonth } from "@finance-tracker/domain";
import type { Database } from "./database.ts";
import { persistLimitChanges, persistTargetChanges } from "./month-amounts.ts";

export async function openMonth(
  db: Database,
  userId: string,
  timezone: string,
  at: Date,
  month?: Month,
): Promise<LedgerSnapshot> {
  return await db.transaction(async (tx) => {
    const books = await tx.snapshot.load(userId);
    const viewed = viewMonth(books, timezone, at, month);
    // First open of a Month stores only missing Limit and Target rows from Category defaults.
    await persistLimitChanges(tx, userId, books.limits, viewed.books.limits);
    await persistTargetChanges(tx, userId, books.targets, viewed.books.targets);
    return viewed.snapshot;
  });
}
