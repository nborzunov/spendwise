import {
  type Expense,
  type FeatureId,
  type Income,
  type Investment,
  type Month,
  type MonthSummary,
  type RecurrentIncome,
  emptyBooks,
  featureOn,
  inMonth,
  monthInTimezone,
  monthSummaryOf,
  openRecurrent,
  scheduledIncome,
  viewMonth,
} from "@finance-tracker/domain";
import type { BooksStore } from "./books-store.ts";
import type { Database } from "./database.ts";
import { persistLimitChanges, persistTargetChanges } from "./month-amounts.ts";

export async function openMonth(
  db: Database,
  userId: string,
  timezone: string,
  at: Date,
  month?: Month,
): Promise<MonthSummary> {
  return await db.transaction(async (tx) => {
    const books = await tx.snapshot.load(userId);
    const viewed = viewMonth(books, timezone, at, month);
    // First open of a Month stores only missing Limit and Target rows from Category defaults.
    await persistLimitChanges(tx, userId, books.limits, viewed.books.limits);
    await persistTargetChanges(tx, userId, books.targets, viewed.books.targets);
    return monthSummaryOf(viewed.snapshot);
  });
}

export const openMonthSummary = openMonth;

/** Pure Month lists — no Limit/Target materialisation. */
export async function listMonthExpenses(
  store: BooksStore,
  userId: string,
  timezone: string,
  at: Date,
  month?: Month,
  categoryId?: string,
): Promise<Expense[]> {
  const books = (await store.loadBooks(userId)) ?? emptyBooks();
  const viewed = month ?? monthInTimezone(at, timezone);
  return books.expenses.filter(
    (expense) =>
      inMonth(expense.date, viewed) &&
      (categoryId === undefined || expense.categoryId === categoryId),
  );
}

export async function listMonthInvestments(
  store: BooksStore,
  userId: string,
  timezone: string,
  at: Date,
  month?: Month,
  categoryId?: string,
): Promise<Investment[]> {
  const books = (await store.loadBooks(userId)) ?? emptyBooks();
  const disabled = new Set<FeatureId>(books.disabledFeatures);
  if (!featureOn(disabled, "investments")) {
    return [];
  }
  const viewed = month ?? monthInTimezone(at, timezone);
  return books.investments.filter(
    (investment) =>
      inMonth(investment.date, viewed) &&
      (categoryId === undefined || investment.categoryId === categoryId),
  );
}

export async function listMonthIncomes(
  store: BooksStore,
  userId: string,
  timezone: string,
  at: Date,
  month?: Month,
): Promise<Income[]> {
  const books = (await store.loadBooks(userId)) ?? emptyBooks();
  const disabled = new Set<FeatureId>(books.disabledFeatures);
  if (!featureOn(disabled, "income")) {
    return [];
  }
  const viewed = month ?? monthInTimezone(at, timezone);
  const applyRecurrent = featureOn(disabled, "recurrentIncome");
  const scheduled = applyRecurrent ? scheduledIncome(books.recurrent, viewed) : [];
  return [
    ...scheduled,
    ...books.incomes.filter((income) => inMonth(income.date, viewed)),
  ];
}

export async function loadRecurrentIncome(
  store: BooksStore,
  userId: string,
): Promise<RecurrentIncome | null> {
  const books = (await store.loadBooks(userId)) ?? emptyBooks();
  const disabled = new Set<FeatureId>(books.disabledFeatures);
  if (!featureOn(disabled, "recurrentIncome")) {
    return null;
  }
  return openRecurrent(books.recurrent);
}
