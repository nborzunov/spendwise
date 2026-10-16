import type { MonthAmount } from "@finance-tracker/domain";
import type { LimitsStore, Tx } from "./database.ts";

export async function persistLimitChanges(
  tx: Tx,
  userId: string,
  before: readonly MonthAmount[],
  after: readonly MonthAmount[],
): Promise<void> {
  await persistAmountChanges(before, after, (entry) => tx.limits.upsertLimit(userId, entry));
}

export async function persistTargetChanges(
  tx: Tx,
  userId: string,
  before: readonly MonthAmount[],
  after: readonly MonthAmount[],
): Promise<void> {
  await persistAmountChanges(before, after, (entry) => tx.limits.upsertTarget(userId, entry));
}

export async function replaceCategoryMonthAmounts(
  limits: LimitsStore,
  userId: string,
  categoryId: string,
  kind: "expense" | "investment",
  nextLimits: readonly MonthAmount[],
  nextTargets: readonly MonthAmount[],
): Promise<void> {
  if (kind === "investment") {
    await limits.removeLimitsForCategory(userId, categoryId);
    for (const entry of nextTargets.filter((amount) => amount.categoryId === categoryId)) {
      await limits.upsertTarget(userId, entry);
    }
    return;
  }
  await limits.removeTargetsForCategory(userId, categoryId);
  for (const entry of nextLimits.filter((amount) => amount.categoryId === categoryId)) {
    await limits.upsertLimit(userId, entry);
  }
}

async function persistAmountChanges(
  before: readonly MonthAmount[],
  after: readonly MonthAmount[],
  upsert: (entry: MonthAmount) => Promise<void>,
): Promise<void> {
  for (const entry of after) {
    const prior = before.find(
      (amount) =>
        amount.categoryId === entry.categoryId &&
        amount.month.year === entry.month.year &&
        amount.month.month === entry.month.month,
    );
    if (!prior || prior.amount !== entry.amount) {
      await upsert(entry);
    }
  }
}
