import { setOpening as setOpeningOn } from "@finance-tracker/domain";
import type { Database, Tx } from "./database.ts";

export async function setOpening(
  db: Database,
  userId: string,
  opening: number,
  key?: string,
): Promise<void> {
  await db.transaction(async (tx) => {
    if (key && (await tx.idempotency.find(userId, key))) {
      return;
    }
    const books = await tx.snapshot.load(userId);
    const next = setOpeningOn(books, opening);
    await tx.cash.saveOpening(userId, next.opening ?? 0);
    await remember(tx, userId, key, "opening", null);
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
