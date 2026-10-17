import {
  DuplicateCategoryError,
  InvalidNameError,
  UnknownCategoryError,
} from "@finance-tracker/domain";
import { expect } from "jsr:@std/expect";
import {
  createExpenseCategory,
  createInvestmentCategory,
  editExpenseCategory,
  reorderCategories,
  setCategoryArchived,
} from "./categories.ts";
import { createTestStore } from "./test-store.ts";
import { seedBooks } from "./seed-books.ts";

Deno.test("creating an Expense Category stores its name and default Limit", async () => {
  const db = await createTestStore();
  await seedBooks(db, "ada", emptyBooksSeed());

  const saved = await createExpenseCategory(db, "ada", { name: "Groceries", defaultLimit: 400 });

  expect(saved.category).toEqual({
    id: "1",
    name: "Groceries",
    defaultLimit: 400,
    archived: false,
  });
  expect((await db.loadBooks("ada"))?.categories).toEqual([saved.category]);
});

Deno.test("editing an Expense Category replaces that row", async () => {
  const db = await createTestStore();
  await seedBooks(db, "ada", {
    ...emptyBooksSeed(),
    categories: [{ id: "1", name: "Groceries", defaultLimit: 400, archived: false }],
  });

  const saved = await editExpenseCategory(db, "ada", "1", { name: "Food", defaultLimit: 350 });

  expect(saved.category).toEqual({
    id: "1",
    name: "Food",
    defaultLimit: 350,
    archived: false,
  });
});

Deno.test("a blank Category name is refused and nothing is saved", async () => {
  const db = await createTestStore();
  await seedBooks(db, "ada", emptyBooksSeed());

  await expect(createExpenseCategory(db, "ada", { name: "  " })).rejects.toThrow(InvalidNameError);
  expect((await db.loadBooks("ada"))?.categories ?? []).toEqual([]);
});

Deno.test("a duplicate Expense Category name is refused", async () => {
  const db = await createTestStore();
  await seedBooks(db, "ada", {
    ...emptyBooksSeed(),
    categories: [{ id: "1", name: "Groceries", defaultLimit: 0, archived: false }],
  });

  await expect(createExpenseCategory(db, "ada", { name: "Groceries" })).rejects.toThrow(
    DuplicateCategoryError,
  );
});

Deno.test("creating an Investment Category stores its default Target", async () => {
  const db = await createTestStore();
  await seedBooks(db, "ada", emptyBooksSeed());

  const saved = await createInvestmentCategory(db, "ada", { name: "ETFs", defaultTarget: 500 });

  expect(saved.category).toEqual({
    id: "1",
    name: "ETFs",
    defaultTarget: 500,
    archived: false,
  });
});

Deno.test("reordering Categories of one kind stores the new order", async () => {
  const db = await createTestStore();
  await seedBooks(db, "ada", {
    ...emptyBooksSeed(),
    categories: [
      { id: "1", name: "A", defaultLimit: 0, archived: false },
      { id: "2", name: "B", defaultLimit: 0, archived: false },
      { id: "3", name: "C", defaultLimit: 0, archived: false },
    ],
  });

  await reorderCategories(db, "ada", "expense", ["3", "1"]);

  expect((await db.loadBooks("ada"))?.categories.map((category) => category.id)).toEqual([
    "3",
    "2",
    "1",
  ]);
});

Deno.test("archiving a Category marks it archived", async () => {
  const db = await createTestStore();
  await seedBooks(db, "ada", {
    ...emptyBooksSeed(),
    categories: [{ id: "1", name: "Gym", defaultLimit: 0, archived: false }],
  });

  await setCategoryArchived(db, "ada", "1", true);

  expect((await db.loadBooks("ada"))?.categories[0]?.archived).toBe(true);
});

Deno.test("archiving an unknown Category is refused", async () => {
  const db = await createTestStore();
  await seedBooks(db, "ada", emptyBooksSeed());

  await expect(setCategoryArchived(db, "ada", "nope", true)).rejects.toThrow(UnknownCategoryError);
});

Deno.test("repeating create with the same key returns the first Category", async () => {
  const db = await createTestStore();
  await seedBooks(db, "ada", emptyBooksSeed());

  const first = await createExpenseCategory(db, "ada", { name: "Groceries" }, "key-cat");
  const second = await createExpenseCategory(db, "ada", { name: "Other" }, "key-cat");

  expect(second.category).toEqual(first.category);
  expect((await db.loadBooks("ada"))?.categories).toEqual([first.category]);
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
