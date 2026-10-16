import { openingFrom } from "@finance-tracker/domain";
import type { Database } from "./database.ts";
import { remember } from "./idempotency.ts";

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
    await tx.cash.saveOpening(userId, openingFrom(opening));
    await remember(tx, userId, key, "opening", null);
  });
}
