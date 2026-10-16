import {
  type Month,
  setMonthLimitAmounts,
  setMonthTargetAmounts,
} from "@finance-tracker/domain";
import type { Database } from "./database.ts";
import { remember } from "./idempotency.ts";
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
    const before = await tx.limits.listLimits(userId);
    const after = setMonthLimitAmounts(
      before,
      await tx.categories.listExpense(userId),
      categoryId,
      limit,
      month,
    );
    await persistLimitChanges(tx, userId, before, after);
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
    const before = await tx.limits.listTargets(userId);
    const after = setMonthTargetAmounts(
      before,
      await tx.categories.listInvestment(userId),
      categoryId,
      target,
      month,
    );
    await persistTargetChanges(tx, userId, before, after);
    await remember(tx, userId, key, "month-target", null);
  });
}
