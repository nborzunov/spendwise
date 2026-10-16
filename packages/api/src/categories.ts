import {
  archivedCategory,
  type CategoryInput,
  type CategoryKind,
  changeKind,
  editedExpenseCategory,
  editedInvestmentCategory,
  emptyBooks,
  type ExpenseCategory,
  expenseCategoryFrom,
  type InvestmentCategory,
  type InvestmentCategoryInput,
  investmentCategoryFrom,
  moveMonthAmounts,
  reorderCategories as reorderOn,
  UnknownCategoryError,
  UnknownInvestmentCategoryError,
} from "@finance-tracker/domain";
import type { Database, Tx } from "./database.ts";
import { remember } from "./idempotency.ts";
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
    const siblings = await tx.categories.listExpense(userId);
    const category = expenseCategoryFrom(await tx.ids.next(userId), input, siblings);
    await tx.categories.upsertExpense(userId, category);
    await remember(tx, userId, key, "expense-category", category.id);
    return { category };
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
    const siblings = await tx.categories.listExpense(userId);
    const current = siblings.find((category) => category.id === id);
    if (!current) {
      throw new UnknownCategoryError();
    }
    const category = editedExpenseCategory(
      current,
      input,
      siblings.filter((sibling) => sibling.id !== id),
    );
    await tx.categories.upsertExpense(userId, category);
    await remember(tx, userId, key, "expense-category", category.id);
    return { category };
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
    const siblings = await tx.categories.listInvestment(userId);
    const category = investmentCategoryFrom(await tx.ids.next(userId), input, siblings);
    await tx.categories.upsertInvestment(userId, category);
    await remember(tx, userId, key, "investment-category", category.id);
    return { category };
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
    const siblings = await tx.categories.listInvestment(userId);
    const current = siblings.find((category) => category.id === id);
    if (!current) {
      throw new UnknownInvestmentCategoryError();
    }
    const category = editedInvestmentCategory(
      current,
      input,
      siblings.filter((sibling) => sibling.id !== id),
    );
    await tx.categories.upsertInvestment(userId, category);
    await remember(tx, userId, key, "investment-category", category.id);
    return { category };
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
    if (kind === "investment") {
      const listed = await tx.categories.listInvestment(userId);
      const next = reorderOn({ ...emptyBooks(), investmentCategories: listed }, kind, ids);
      await tx.categories.replaceInvestment(userId, next.investmentCategories);
    } else {
      const listed = await tx.categories.listExpense(userId);
      const next = reorderOn({ ...emptyBooks(), categories: listed }, kind, ids);
      await tx.categories.replaceExpense(userId, next.categories);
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
    const expense = (await tx.categories.listExpense(userId)).find(
      (category) => category.id === id,
    );
    if (expense) {
      await tx.categories.upsertExpense(userId, archivedCategory(expense, archived));
      await remember(tx, userId, key, "category-archived", null);
      return;
    }
    const investment = (await tx.categories.listInvestment(userId)).find(
      (category) => category.id === id,
    );
    if (!investment) {
      throw new UnknownCategoryError();
    }
    await tx.categories.upsertInvestment(userId, archivedCategory(investment, archived));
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
    const categories = await tx.categories.listExpense(userId);
    const investmentCategories = await tx.categories.listInvestment(userId);
    const expenses = await tx.expenses.listForCategory(userId, id);
    const investments = await tx.investments.listForCategory(userId, id);
    const limits = await tx.limits.listLimitsForCategory(userId, id);
    const targets = await tx.limits.listTargetsForCategory(userId, id);
    const books = {
      ...emptyBooks(),
      categories,
      investmentCategories,
      expenses,
      investments,
      limits,
      targets,
    };
    const changed = changeKind(books, id, kind);
    if (!changed.changed) {
      await remember(tx, userId, key, "category-kind", null);
      return;
    }
    const next = moveMonthAmounts(changed.books, id, kind);
    // Destination Category first, then that Category's Transactions and Month amounts, then drop the source.
    if (kind === "investment") {
      const moved = next.investmentCategories.find((category) => category.id === id);
      if (!moved) {
        throw new UnknownCategoryError();
      }
      await tx.categories.upsertInvestment(userId, moved);
      for (const expense of expenses) {
        await tx.investments.insert(userId, expense);
        await tx.expenses.remove(userId, expense.id);
      }
      await replaceCategoryMonthAmounts(tx.limits, userId, id, kind, next.limits, next.targets);
      await tx.categories.removeExpense(userId, id);
    } else {
      const moved = next.categories.find((category) => category.id === id);
      if (!moved) {
        throw new UnknownInvestmentCategoryError();
      }
      await tx.categories.upsertExpense(userId, moved);
      for (const investment of investments) {
        await tx.expenses.insert(userId, investment);
        await tx.investments.remove(userId, investment.id);
      }
      await replaceCategoryMonthAmounts(tx.limits, userId, id, kind, next.limits, next.targets);
      await tx.categories.removeInvestment(userId, id);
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
