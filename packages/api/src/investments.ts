import {
  type Investment,
  type InvestmentInput,
  investmentFrom,
  UnknownInvestmentError,
} from "@finance-tracker/domain";
import type { Database, Tx } from "./database.ts";

export type InvestmentWrite = { investment: Investment | null };

export async function addInvestment(
  db: Database,
  userId: string,
  input: InvestmentInput,
  key?: string,
): Promise<InvestmentWrite> {
  return await db.transaction(async (tx) => {
    const replayed = await replayInvestment(tx, userId, key);
    if (replayed) {
      return replayed;
    }
    const investment = investmentFrom(
      await tx.ids.next(userId),
      input,
      await tx.investments.categoryExists(userId, input.categoryId),
    );
    await tx.investments.insert(userId, investment);
    await remember(tx, userId, key, "investment", investment.id);
    return { investment };
  });
}

export async function editInvestment(
  db: Database,
  userId: string,
  id: string,
  input: InvestmentInput,
  key?: string,
): Promise<InvestmentWrite> {
  return await db.transaction(async (tx) => {
    const replayed = await replayInvestment(tx, userId, key);
    if (replayed) {
      return replayed;
    }
    if (!(await tx.investments.find(userId, id))) {
      throw new UnknownInvestmentError();
    }
    const investment = investmentFrom(
      id,
      input,
      await tx.investments.categoryExists(userId, input.categoryId),
    );
    await tx.investments.update(userId, investment);
    await remember(tx, userId, key, "investment", investment.id);
    return { investment };
  });
}

export async function deleteInvestment(
  db: Database,
  userId: string,
  id: string,
  key?: string,
): Promise<void> {
  await db.transaction(async (tx) => {
    if (key && (await tx.idempotency.find(userId, key))) {
      return;
    }
    if (!(await tx.investments.find(userId, id))) {
      throw new UnknownInvestmentError();
    }
    await tx.investments.remove(userId, id);
    await remember(tx, userId, key, "investment-delete", null);
  });
}

async function replayInvestment(
  tx: Tx,
  userId: string,
  key: string | undefined,
): Promise<InvestmentWrite | undefined> {
  if (!key) {
    return undefined;
  }
  const prior = await tx.idempotency.find(userId, key);
  if (!prior) {
    return undefined;
  }
  if (!prior.rowId) {
    return { investment: null };
  }
  return { investment: (await tx.investments.find(userId, prior.rowId)) ?? null };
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
