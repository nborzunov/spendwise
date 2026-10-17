import { UnknownFeatureError } from "@finance-tracker/domain";
import { expect } from "jsr:@std/expect";
import { createTestStore } from "./test-store.ts";
import { setFeature } from "./features.ts";
import { seedBooks } from "./seed-books.ts";

Deno.test("turning a Feature off stores it as disabled", async () => {
  const db = await createTestStore();
  await seedBooks(db, "ada", emptyBooksSeed());

  await setFeature(db, "ada", "limits", false);

  expect((await db.loadBooks("ada"))?.disabledFeatures).toEqual(["limits"]);
});

Deno.test("turning a Feature on clears it from disabled", async () => {
  const db = await createTestStore();
  await seedBooks(db, "ada", {
    ...emptyBooksSeed(),
    disabledFeatures: ["limits", "income"],
  });

  await setFeature(db, "ada", "limits", true);

  expect((await db.loadBooks("ada"))?.disabledFeatures).toEqual(["income"]);
});

Deno.test("an unknown Feature toggle is refused and nothing is saved", async () => {
  const db = await createTestStore();
  await seedBooks(db, "ada", emptyBooksSeed());

  await expect(setFeature(db, "ada", "auth", false)).rejects.toThrow(UnknownFeatureError);
  expect((await db.loadBooks("ada"))?.disabledFeatures ?? []).toEqual([]);
});

Deno.test("repeating a Feature toggle with the same key applies once", async () => {
  const db = await createTestStore();
  await seedBooks(db, "ada", emptyBooksSeed());

  await setFeature(db, "ada", "limits", false, "key-feat");
  await setFeature(db, "ada", "limits", true, "key-feat");

  expect((await db.loadBooks("ada"))?.disabledFeatures).toEqual(["limits"]);
});

function emptyBooksSeed() {
  return {
    categories: [],
    investmentCategories: [],
    expenses: [],
    investments: [],
    incomes: [],
    recurrent: [],
    limits: [],
    targets: [],
    disabledFeatures: [],
  };
}
