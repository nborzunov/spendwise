import { InvalidOpeningError } from "@finance-tracker/domain";
import { expect } from "jsr:@std/expect";
import { setOpening } from "./cash.ts";
import { createTestStore } from "./test-store.ts";
import { seedBooks } from "./seed-books.ts";

Deno.test("setting Opening stores the cash on hand", async () => {
  const db = await createTestStore();
  await seedBooks(db, "ada", emptyBooksSeed());

  await setOpening(db, "ada", 2000);

  expect((await db.loadBooks("ada"))?.opening).toBe(2000);
});

Deno.test("a negative Opening is refused and nothing is saved", async () => {
  const db = await createTestStore();
  await seedBooks(db, "ada", emptyBooksSeed());

  await expect(setOpening(db, "ada", -1)).rejects.toThrow(InvalidOpeningError);
  expect((await db.loadBooks("ada"))?.opening).toBeUndefined();
});

Deno.test("repeating Opening with the same key applies once", async () => {
  const db = await createTestStore();
  await seedBooks(db, "ada", emptyBooksSeed());

  await setOpening(db, "ada", 2000, "key-open");
  await setOpening(db, "ada", 50, "key-open");

  expect((await db.loadBooks("ada"))?.opening).toBe(2000);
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
