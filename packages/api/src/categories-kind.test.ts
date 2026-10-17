import { expect } from "jsr:@std/expect";
import { changeCategoryKind } from "./categories.ts";
import { createTestStore } from "./test-store.ts";
import { seedBooks } from "./seed-books.ts";

Deno.test("changing a Category kind moves only that Category's Transactions", async () => {
  const db = await createTestStore();
  await seedBooks(db, "ada", {
    categories: [
      { id: "1", name: "Groceries", defaultLimit: 400, archived: false },
      { id: "2", name: "Rent", defaultLimit: 1000, archived: false },
    ],
    investmentCategories: [],
    expenses: [
      {
        id: "3",
        categoryId: "1",
        amount: 12,
        date: "2026-09-04",
        description: "market",
      },
      {
        id: "4",
        categoryId: "2",
        amount: 900,
        date: "2026-09-01",
        description: "flat",
      },
    ],
    investments: [],
    incomes: [],
    recurrent: [],
    limits: [
      { month: { year: 2026, month: 9 }, categoryId: "1", amount: 400 },
      { month: { year: 2026, month: 9 }, categoryId: "2", amount: 1000 },
    ],
    targets: [],
    disabledFeatures: [],
  });

  await changeCategoryKind(db, "ada", "1", "investment");

  const books = await db.loadBooks("ada");
  expect(books?.categories.map((category) => category.id)).toEqual(["2"]);
  expect(books?.investmentCategories.map((category) => category.id)).toEqual(["1"]);
  expect(books?.expenses).toEqual([
    {
      id: "4",
      categoryId: "2",
      amount: 900,
      date: "2026-09-01",
      description: "flat",
    },
  ]);
  expect(books?.investments).toEqual([
    {
      id: "3",
      categoryId: "1",
      amount: 12,
      date: "2026-09-04",
      description: "market",
    },
  ]);
  expect(books?.limits).toEqual([
    { month: { year: 2026, month: 9 }, categoryId: "2", amount: 1000 },
  ]);
  expect(books?.targets).toEqual([
    { month: { year: 2026, month: 9 }, categoryId: "1", amount: 400 },
  ]);
});
