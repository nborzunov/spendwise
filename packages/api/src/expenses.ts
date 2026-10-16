import {
  type Expense,
  type ExpenseInput,
  expenseFrom,
  UnknownExpenseError,
} from "@finance-tracker/domain";
import type { Database, ExpenseTx } from "./database.ts";

export type ExpenseWrite = { expense: Expense | null };

export async function addExpense(
  db: Database,
  userId: string,
  input: ExpenseInput,
  key?: string,
): Promise<ExpenseWrite> {
  return await db.transaction(async (tx) => {
    const replayed = await replayExpense(tx, userId, key);
    if (replayed) {
      return replayed;
    }
    const expense = expenseFrom(
      await tx.ids.next(userId),
      input,
      await tx.expenses.categoryExists(userId, input.categoryId),
    );
    await tx.expenses.insert(userId, expense);
    await remember(tx, userId, key, "expense", expense.id);
    return { expense };
  });
}

export async function editExpense(
  db: Database,
  userId: string,
  id: string,
  input: ExpenseInput,
  key?: string,
): Promise<ExpenseWrite> {
  return await db.transaction(async (tx) => {
    const replayed = await replayExpense(tx, userId, key);
    if (replayed) {
      return replayed;
    }
    if (!(await tx.expenses.find(userId, id))) {
      throw new UnknownExpenseError();
    }
    const expense = expenseFrom(
      id,
      input,
      await tx.expenses.categoryExists(userId, input.categoryId),
    );
    await tx.expenses.update(userId, expense);
    await remember(tx, userId, key, "expense", expense.id);
    return { expense };
  });
}

export async function deleteExpense(
  db: Database,
  userId: string,
  id: string,
  key?: string,
): Promise<void> {
  await db.transaction(async (tx) => {
    if (key && (await tx.idempotency.find(userId, key))) {
      return;
    }
    if (!(await tx.expenses.find(userId, id))) {
      throw new UnknownExpenseError();
    }
    await tx.expenses.remove(userId, id);
    await remember(tx, userId, key, "expense-delete", null);
  });
}

async function replayExpense(
  tx: ExpenseTx,
  userId: string,
  key: string | undefined,
): Promise<ExpenseWrite | undefined> {
  if (!key) {
    return undefined;
  }
  const prior = await tx.idempotency.find(userId, key);
  if (!prior) {
    return undefined;
  }
  if (!prior.rowId) {
    return { expense: null };
  }
  return { expense: (await tx.expenses.find(userId, prior.rowId)) ?? null };
}

async function remember(
  tx: ExpenseTx,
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
