import {
  type Month,
  setMonthLimit as setLimitOn,
  setMonthTarget as setTargetOn,
} from "@finance-tracker/domain";
import type { Database, Tx } from "./database.ts";
import { persistLimitChanges, persistTargetChanges } from "./month-amounts.ts";

export async function setMonthLimit(
  db: Database,
  userId: string,
  categoryId: string,
  limit: number,
  month: Month,
  key?: string,
): Promise<void> {
  await db.transaction(async (tx) => {
    if (key && (await tx.idempotency.find(userId, key))) {
      return;
    }
    const books = await tx.snapshot.load(userId);
    const next = setLimitOn(books, categoryId, limit, month);
    await persistLimitChanges(tx, userId, books.limits, next.limits);
    await remember(tx, userId, key, "month-limit", null);
  });
}

export async function setMonthTarget(
  db: Database,
  userId: string,
  categoryId: string,
  target: number,
  month: Month,
  key?: string,
): Promise<void> {
  await db.transaction(async (tx) => {
    if (key && (await tx.idempotency.find(userId, key))) {
      return;
    }
    const books = await tx.snapshot.load(userId);
    const next = setTargetOn(books, categoryId, target, month);
    await persistTargetChanges(tx, userId, books.targets, next.targets);
    await remember(tx, userId, key, "month-target", null);
  });
}

async function remember(
  tx: Tx,
  userId: string,
  key: string | undefined,
  kind: string,
  rowId: string | null,
): Promise<void> {
  if (!key) {
    return;
  }
  await tx.idempotency.save(userId, key, kind, rowId);
}
