import {
  clearRecurrentSegments,
  type Income,
  type IncomeInput,
  incomeFrom,
  type Month,
  type RecurrentIncome,
  setRecurrentSegments,
  UnknownIncomeError,
} from "@finance-tracker/domain";
import type { Database, Tx } from "./database.ts";

export type IncomeWrite = { income: Income | null };
export type RecurrentWrite = { income: RecurrentIncome };

export async function addIncome(
  db: Database,
  userId: string,
  input: IncomeInput,
  key?: string,
): Promise<IncomeWrite> {
  return await db.transaction(async (tx) => {
    const replayed = await replayIncome(tx, userId, key);
    if (replayed) {
      return replayed;
    }
    const income = incomeFrom(await tx.ids.next(userId), input);
    await tx.incomes.insert(userId, income);
    await remember(tx, userId, key, "income", income.id);
    return { income };
  });
}

export async function editIncome(
  db: Database,
  userId: string,
  id: string,
  input: IncomeInput,
  key?: string,
): Promise<IncomeWrite> {
  return await db.transaction(async (tx) => {
    const replayed = await replayIncome(tx, userId, key);
    if (replayed) {
      return replayed;
    }
    if (!(await tx.incomes.find(userId, id))) {
      throw new UnknownIncomeError();
    }
    const income = incomeFrom(id, input);
    await tx.incomes.update(userId, income);
    await remember(tx, userId, key, "income", income.id);
    return { income };
  });
}

export async function deleteIncome(
  db: Database,
  userId: string,
  id: string,
  key?: string,
): Promise<void> {
  await db.transaction(async (tx) => {
    if (key && (await tx.idempotency.find(userId, key))) {
      return;
    }
    if (!(await tx.incomes.find(userId, id))) {
      throw new UnknownIncomeError();
    }
    await tx.incomes.remove(userId, id);
    await remember(tx, userId, key, "income-delete", null);
  });
}

export async function setRecurrentIncome(
  db: Database,
  userId: string,
  input: { amount: number; description: string },
  current: Month,
  key?: string,
): Promise<RecurrentWrite> {
  return await db.transaction(async (tx) => {
    if (key) {
      const prior = await tx.idempotency.find(userId, key);
      if (prior) {
        const segments = await tx.recurrent.load(userId);
        const open = segments.find((segment) => !segment.end);
        return {
          income: open
            ? { amount: open.amount, description: open.description }
            : { amount: input.amount, description: input.description },
        };
      }
    }
    const set = setRecurrentSegments(await tx.recurrent.load(userId), input, current);
    await tx.recurrent.save(userId, set.segments);
    await remember(tx, userId, key, "recurrent", null);
    return { income: set.income };
  });
}

export async function clearRecurrentIncome(
  db: Database,
  userId: string,
  current: Month,
  key?: string,
): Promise<void> {
  await db.transaction(async (tx) => {
    if (key && (await tx.idempotency.find(userId, key))) {
      return;
    }
    const cleared = clearRecurrentSegments(await tx.recurrent.load(userId), current);
    await tx.recurrent.save(userId, cleared);
    await remember(tx, userId, key, "recurrent-clear", null);
  });
}

async function replayIncome(
  tx: Tx,
  userId: string,
  key: string | undefined,
): Promise<IncomeWrite | undefined> {
  if (!key) {
    return undefined;
  }
  const prior = await tx.idempotency.find(userId, key);
  if (!prior) {
    return undefined;
  }
  if (!prior.rowId) {
    return { income: null };
  }
  return { income: (await tx.incomes.find(userId, prior.rowId)) ?? null };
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
