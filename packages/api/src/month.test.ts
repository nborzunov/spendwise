import { expect } from "jsr:@std/expect";
import { createTestStore } from "./test-store.ts";
import { seedBooks } from "./seed-books.ts";
import { openMonth } from "./month.ts";

Deno.test("opening a Month stores missing default Limits without rewriting Expenses", async () => {
  const db = await createTestStore();
  await seedBooks(db, "ada", {
    categories: [{ id: "1", name: "Groceries", defaultLimit: 400, archived: false }],
    investmentCategories: [{ id: "2", name: "ETFs", defaultTarget: 500, archived: false }],
    expenses: [
      {
        id: "3",
        categoryId: "1",
        amount: 12,
        date: "2026-09-04",
        description: "market",
      },
    ],
    investments: [],
    incomes: [],
    recurrent: [],
    limits: [],
    targets: [],
    disabledFeatures: [],
  });

  const snapshot = await openMonth(
    db,
    "ada",
    "UTC",
    new Date("2026-09-15T12:00:00Z"),
    { year: 2026, month: 9 },
  );

  expect(snapshot.expenses).toEqual([
    {
      id: "3",
      categoryId: "1",
      amount: 12,
      date: "2026-09-04",
      description: "market",
    },
  ]);
  expect(snapshot.limits).toEqual([
    { categoryId: "1", limit: 400, spent: 12, overspend: false },
  ]);
  const books = await db.loadBooks("ada");
  expect(books?.expenses).toHaveLength(1);
  expect(books?.limits).toEqual([
    { month: { year: 2026, month: 9 }, categoryId: "1", amount: 400 },
  ]);
  expect(books?.targets).toEqual([
    { month: { year: 2026, month: 9 }, categoryId: "2", amount: 500 },
  ]);
});

Deno.test("reopening a Month keeps an existing Limit and does not rewrite it", async () => {
  const db = await createTestStore();
  await seedBooks(db, "ada", {
    categories: [{ id: "1", name: "Groceries", defaultLimit: 400, archived: false }],
    investmentCategories: [],
    expenses: [],
    investments: [],
    incomes: [],
    recurrent: [],
    limits: [{ month: { year: 2026, month: 9 }, categoryId: "1", amount: 350 }],
    targets: [],
    disabledFeatures: [],
  });

  await openMonth(db, "ada", "UTC", new Date("2026-09-15T12:00:00Z"), {
    year: 2026,
    month: 9,
  });

  expect((await db.loadBooks("ada"))?.limits).toEqual([
    { month: { year: 2026, month: 9 }, categoryId: "1", amount: 350 },
  ]);
});
