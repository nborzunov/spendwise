import type { Income } from "@finance-tracker/domain";
import { InvalidAmountError, UnknownIncomeError } from "@finance-tracker/domain";
import { expect } from "jsr:@std/expect";
import { createTestStore } from "./test-store.ts";
import { seedBooks } from "./seed-books.ts";
import { addIncome, clearRecurrentIncome, deleteIncome, editIncome, setRecurrentIncome } from "./income.ts";

const salary = {
  amount: 3000,
  date: "2026-09-04",
  description: "salary",
};

Deno.test("adding Income records it", async () => {
  const db = await createTestStore();
  await seedBooks(db, "ada", empty());

  const saved = await addIncome(db, "ada", salary);

  expect(saved.income).toEqual({
    id: "1",
    amount: 3000,
    date: "2026-09-04",
    description: "salary",
  });
  expect((await db.loadBooks("ada"))?.incomes).toEqual([saved.income]);
});

Deno.test("a non-positive Income is refused and nothing is saved", async () => {
  const db = await createTestStore();
  await seedBooks(db, "ada", empty());

  await expect(addIncome(db, "ada", { ...salary, amount: 0 })).rejects.toThrow(InvalidAmountError);
  expect((await db.loadBooks("ada"))?.incomes ?? []).toEqual([]);
});

Deno.test("editing Income replaces that row", async () => {
  const db = await createTestStore();
  await seedBooks(db, "ada", empty());
  const added = await addIncome(db, "ada", salary);

  const saved = await editIncome(db, "ada", added.income?.id ?? "", {
    amount: 2500,
    date: "2026-09-05",
    description: "bonus",
  });

  expect(saved.income).toEqual({
    id: "1",
    amount: 2500,
    date: "2026-09-05",
    description: "bonus",
  });
});

Deno.test("editing a missing Income is refused", async () => {
  const db = await createTestStore();
  await seedBooks(db, "ada", empty());
  await expect(editIncome(db, "ada", "nope", salary)).rejects.toThrow(UnknownIncomeError);
});

Deno.test("deleting Income removes it", async () => {
  const db = await createTestStore();
  await seedBooks(db, "ada", empty());
  const added = await addIncome(db, "ada", salary);
  await deleteIncome(db, "ada", added.income?.id ?? "");
  expect((await db.loadBooks("ada"))?.incomes ?? []).toEqual([]);
});

Deno.test("repeating an add with the same key returns the first Income", async () => {
  const db = await createTestStore();
  await seedBooks(db, "ada", empty());

  const first = await addIncome(db, "ada", salary, "key-1");
  const second = await addIncome(db, "ada", { ...salary, amount: 99 }, "key-1");

  expect(second.income).toEqual(first.income);
  expect((await db.loadBooks("ada"))?.incomes).toEqual([first.income]);
});

Deno.test("setting Recurrent Income opens a segment for this Month", async () => {
  const db = await createTestStore();
  await seedBooks(db, "ada", empty());

  const saved = await setRecurrentIncome(
    db,
    "ada",
    { amount: 3000, description: "salary" },
    { year: 2026, month: 9 },
  );

  expect(saved.income).toEqual({ amount: 3000, description: "salary" });
  expect((await db.loadBooks("ada"))?.recurrent).toEqual([
    { amount: 3000, description: "salary", start: { year: 2026, month: 9 } },
  ]);
});

Deno.test("clearing Recurrent Income ends the open segment", async () => {
  const db = await createTestStore();
  await seedBooks(db, "ada", empty());
  await setRecurrentIncome(db, "ada", { amount: 3000, description: "salary" }, { year: 2026, month: 9 });

  await clearRecurrentIncome(db, "ada", { year: 2026, month: 10 });

  expect((await db.loadBooks("ada"))?.recurrent).toEqual([
    {
      amount: 3000,
      description: "salary",
      start: { year: 2026, month: 9 },
      end: { year: 2026, month: 10 },
    },
  ]);
});

Deno.test("repeating a set of Recurrent Income with the same key applies once", async () => {
  const db = await createTestStore();
  await seedBooks(db, "ada", empty());

  await setRecurrentIncome(
    db,
    "ada",
    { amount: 3000, description: "salary" },
    { year: 2026, month: 9 },
    "key-r",
  );
  await setRecurrentIncome(
    db,
    "ada",
    { amount: 99, description: "other" },
    { year: 2026, month: 9 },
    "key-r",
  );

  expect((await db.loadBooks("ada"))?.recurrent).toEqual([
    { amount: 3000, description: "salary", start: { year: 2026, month: 9 } },
  ]);
});

function empty() {
  return {
    categories: [],
    investmentCategories: [],
    expenses: [],
    investments: [],
    incomes: [] as Income[],
    recurrent: [],
    limits: [],
    targets: [],
    disabledFeatures: [],
  };
}
