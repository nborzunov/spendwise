import { InvalidLimitError, UnknownCategoryError } from "@finance-tracker/domain";
import { expect } from "jsr:@std/expect";
import { createTestStore } from "./test-store.ts";
import { seedBooks } from "./seed-books.ts";
import { setMonthLimit, setMonthTarget } from "./limits.ts";

Deno.test("setting a Month Limit stores that Category's amount for the Month", async () => {
  const db = await createTestStore();
  await seedBooks(db, "ada", {
    categories: [{ id: "1", name: "Groceries", defaultLimit: 400, archived: false }],
    investmentCategories: [],
    expenses: [
      {
        id: "2",
        categoryId: "1",
        amount: 10,
        date: "2026-09-04",
        description: "keep",
      },
    ],
    investments: [],
    incomes: [],
    recurrent: [],
    limits: [],
    targets: [],
    disabledFeatures: [],
  });

  await setMonthLimit(db, "ada", "1", 350, { year: 2026, month: 9 });

  const books = await db.loadBooks("ada");
  expect(books?.limits).toEqual([
    { month: { year: 2026, month: 9 }, categoryId: "1", amount: 350 },
  ]);
  expect(books?.expenses).toEqual([
    {
      id: "2",
      categoryId: "1",
      amount: 10,
      date: "2026-09-04",
      description: "keep",
    },
  ]);
});

Deno.test("a negative Month Limit is refused and Expenses stay", async () => {
  const db = await createTestStore();
  await seedBooks(db, "ada", {
    categories: [{ id: "1", name: "Groceries", defaultLimit: 400, archived: false }],
    investmentCategories: [],
    expenses: [
      {
        id: "2",
        categoryId: "1",
        amount: 10,
        date: "2026-09-04",
        description: "keep",
      },
    ],
    investments: [],
    incomes: [],
    recurrent: [],
    limits: [],
    targets: [],
    disabledFeatures: [],
  });

  await expect(setMonthLimit(db, "ada", "1", -1, { year: 2026, month: 9 })).rejects.toThrow(
    InvalidLimitError,
  );
  expect((await db.loadBooks("ada"))?.expenses).toHaveLength(1);
  expect((await db.loadBooks("ada"))?.limits ?? []).toEqual([]);
});

Deno.test("an unknown Category Limit is refused", async () => {
  const db = await createTestStore();
  await seedBooks(db, "ada", {
    categories: [{ id: "1", name: "Groceries", defaultLimit: 400, archived: false }],
    investmentCategories: [],
    expenses: [],
    investments: [],
    incomes: [],
    recurrent: [],
    limits: [],
    targets: [],
    disabledFeatures: [],
  });

  await expect(setMonthLimit(db, "ada", "missing", 10, { year: 2026, month: 9 })).rejects.toThrow(
    UnknownCategoryError,
  );
});

Deno.test("a repeated Month Limit write applies once", async () => {
  const db = await createTestStore();
  await seedBooks(db, "ada", {
    categories: [{ id: "1", name: "Groceries", defaultLimit: 400, archived: false }],
    investmentCategories: [],
    expenses: [],
    investments: [],
    incomes: [],
    recurrent: [],
    limits: [],
    targets: [],
    disabledFeatures: [],
  });

  await setMonthLimit(db, "ada", "1", 350, { year: 2026, month: 9 }, "limit-1");
  await setMonthLimit(db, "ada", "1", 999, { year: 2026, month: 9 }, "limit-1");

  expect((await db.loadBooks("ada"))?.limits).toEqual([
    { month: { year: 2026, month: 9 }, categoryId: "1", amount: 350 },
  ]);
});

Deno.test("setting a Month Target leaves other Categories alone", async () => {
  const db = await createTestStore();
  await seedBooks(db, "ada", {
    categories: [],
    investmentCategories: [
      { id: "1", name: "ETFs", defaultTarget: 500, archived: false },
      { id: "2", name: "Bonds", defaultTarget: 200, archived: false },
    ],
    expenses: [],
    investments: [],
    incomes: [],
    recurrent: [],
    limits: [],
    targets: [{ month: { year: 2026, month: 9 }, categoryId: "2", amount: 200 }],
    disabledFeatures: [],
  });

  await setMonthTarget(db, "ada", "1", 600, { year: 2026, month: 9 });

  expect((await db.loadBooks("ada"))?.targets).toEqual([
    { month: { year: 2026, month: 9 }, categoryId: "1", amount: 600 },
    { month: { year: 2026, month: 9 }, categoryId: "2", amount: 200 },
  ]);
});
