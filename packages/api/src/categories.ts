import {
  type CategoryInput,
  type CategoryKind,
  changeKind,
  createExpenseCategory as createExpenseOn,
  createInvestmentCategory as createInvestmentOn,
  editExpenseCategory as editExpenseOn,
  editInvestmentCategory as editInvestmentOn,
  type ExpenseCategory,
  type InvestmentCategory,
  type InvestmentCategoryInput,
  moveMonthAmounts,
  reorderCategories as reorderOn,
  setCategoryArchived as setArchivedOn,
} from "@finance-tracker/domain";
import type { Database, Tx } from "./database.ts";
import { replaceCategoryMonthAmounts } from "./month-amounts.ts";

export type CategoryWrite = {
  category: ExpenseCategory | InvestmentCategory | null;
};

export async function createExpenseCategory(
  db: Database,
  userId: string,
  input: CategoryInput,
  key?: string,
): Promise<CategoryWrite> {
  return await db.transaction(async (tx) => {
    const replayed = await replayCategory(tx, userId, key, "expense");
    if (replayed) {
      return replayed;
    }
    const books = await tx.snapshot.load(userId);
    const created = createExpenseOn(books, await tx.ids.next(userId), input);
    await tx.categories.saveExpense(userId, created.books.categories);
    await remember(tx, userId, key, "expense-category", created.category.id);
    return { category: created.category };
  });
}

export async function editExpenseCategory(
  db: Database,
  userId: string,
  id: string,
  input: CategoryInput,
  key?: string,
): Promise<CategoryWrite> {
  return await db.transaction(async (tx) => {
    const replayed = await replayCategory(tx, userId, key, "expense");
    if (replayed) {
      return replayed;
    }
    const books = await tx.snapshot.load(userId);
    const edited = editExpenseOn(books, id, input);
    await tx.categories.saveExpense(userId, edited.books.categories);
    await remember(tx, userId, key, "expense-category", edited.category.id);
    return { category: edited.category };
  });
}

export async function createInvestmentCategory(
  db: Database,
  userId: string,
  input: InvestmentCategoryInput,
  key?: string,
): Promise<CategoryWrite> {
  return await db.transaction(async (tx) => {
    const replayed = await replayCategory(tx, userId, key, "investment");
    if (replayed) {
      return replayed;
    }
    const books = await tx.snapshot.load(userId);
    const created = createInvestmentOn(books, await tx.ids.next(userId), input);
    await tx.categories.saveInvestment(userId, created.books.investmentCategories);
    await remember(tx, userId, key, "investment-category", created.category.id);
    return { category: created.category };
  });
}

export async function editInvestmentCategory(
  db: Database,
  userId: string,
  id: string,
  input: InvestmentCategoryInput,
  key?: string,
): Promise<CategoryWrite> {
  return await db.transaction(async (tx) => {
    const replayed = await replayCategory(tx, userId, key, "investment");
    if (replayed) {
      return replayed;
    }
    const books = await tx.snapshot.load(userId);
    const edited = editInvestmentOn(books, id, input);
    await tx.categories.saveInvestment(userId, edited.books.investmentCategories);
    await remember(tx, userId, key, "investment-category", edited.category.id);
    return { category: edited.category };
  });
}

export async function reorderCategories(
  db: Database,
  userId: string,
  kind: CategoryKind,
  ids: readonly string[],
  key?: string,
): Promise<void> {
  await db.transaction(async (tx) => {
    if (key && (await tx.idempotency.find(userId, key))) {
      return;
    }
    const books = await tx.snapshot.load(userId);
    const next = reorderOn(books, kind, ids);
    if (kind === "investment") {
      await tx.categories.saveInvestment(userId, next.investmentCategories);
    } else {
      await tx.categories.saveExpense(userId, next.categories);
    }
    await remember(tx, userId, key, "category-order", null);
  });
}

export async function setCategoryArchived(
  db: Database,
  userId: string,
  id: string,
  archived: boolean,
  key?: string,
): Promise<void> {
  await db.transaction(async (tx) => {
    if (key && (await tx.idempotency.find(userId, key))) {
      return;
    }
    const books = await tx.snapshot.load(userId);
    const next = setArchivedOn(books, id, archived);
    await tx.categories.saveExpense(userId, next.categories);
    await tx.categories.saveInvestment(userId, next.investmentCategories);
    await remember(tx, userId, key, "category-archived", null);
  });
}

export async function changeCategoryKind(
  db: Database,
  userId: string,
  id: string,
  kind: CategoryKind,
  key?: string,
): Promise<void> {
  await db.transaction(async (tx) => {
    if (key && (await tx.idempotency.find(userId, key))) {
      return;
    }
    const books = await tx.snapshot.load(userId);
    const changed = changeKind(books, id, kind);
    if (!changed.changed) {
      await remember(tx, userId, key, "category-kind", null);
      return;
    }
    const next = moveMonthAmounts(changed.books, id, kind);
    // Destination Category first, then that Category's Transactions and Month amounts, then drop the source.
    if (kind === "investment") {
      await tx.categories.saveInvestment(userId, next.investmentCategories);
      for (const expense of books.expenses.filter((row) => row.categoryId === id)) {
        await tx.investments.insert(userId, expense);
        await tx.expenses.remove(userId, expense.id);
      }
      await replaceCategoryMonthAmounts(tx.limits, userId, id, kind, next.limits, next.targets);
      await tx.categories.saveExpense(userId, next.categories);
    } else {
      await tx.categories.saveExpense(userId, next.categories);
      for (const investment of books.investments.filter((row) => row.categoryId === id)) {
        await tx.expenses.insert(userId, investment);
        await tx.investments.remove(userId, investment.id);
      }
      await replaceCategoryMonthAmounts(tx.limits, userId, id, kind, next.limits, next.targets);
      await tx.categories.saveInvestment(userId, next.investmentCategories);
    }
    await remember(tx, userId, key, "category-kind", null);
  });
}

async function replayCategory(
  tx: Tx,
  userId: string,
  key: string | undefined,
  kind: "expense" | "investment",
): Promise<CategoryWrite | undefined> {
  if (!key) {
    return undefined;
  }
  const prior = await tx.idempotency.find(userId, key);
  if (!prior) {
    return undefined;
  }
  if (!prior.rowId) {
    return { category: null };
  }
  const list =
    kind === "expense"
      ? await tx.categories.listExpense(userId)
      : await tx.categories.listInvestment(userId);
  return { category: list.find((category) => category.id === prior.rowId) ?? null };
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
