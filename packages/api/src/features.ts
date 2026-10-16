import { setFeature as setFeatureOn } from "@finance-tracker/domain";
import type { Database, Tx } from "./database.ts";

export async function setFeature(
  db: Database,
  userId: string,
  id: string,
  enabled: boolean,
  key?: string,
): Promise<void> {
  await db.transaction(async (tx) => {
    if (key && (await tx.idempotency.find(userId, key))) {
      return;
    }
    const books = await tx.snapshot.load(userId);
    const next = setFeatureOn(books, id, enabled);
    await tx.features.saveDisabled(userId, next.disabledFeatures);
    await remember(tx, userId, key, "feature", null);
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
