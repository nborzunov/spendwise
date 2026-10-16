import { toggleDisabledFeatures } from "@finance-tracker/domain";
import type { Database } from "./database.ts";
import { remember } from "./idempotency.ts";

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
    const next = toggleDisabledFeatures(await tx.features.loadDisabled(userId), id, enabled);
    await tx.features.saveDisabled(userId, next);
    await remember(tx, userId, key, "feature", null);
  });
}
