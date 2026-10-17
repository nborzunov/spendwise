import type { Expense } from "@finance-tracker/domain";
import { InvalidAmountError, UnknownCategoryError, UnknownExpenseError } from "@finance-tracker/domain";
import { expect } from "jsr:@std/expect";
import { addExpense, deleteExpense, editExpense } from "./expenses.ts";
import { createTestStore } from "./test-store.ts";
import { seedBooks } from "./seed-books.ts";

const market = {
  categoryId: "1",
  amount: 12.5,
  date: "2026-09-04",
  description: "market",
};

Deno.test("adding an Expense records it against the Category", async () => {
  const db = await createTestStore();
  await seedBooks(db, "ada", booksWithGroceries());

  const saved = await addExpense(db, "ada", market);

  expect(saved.expense).toEqual({
    id: "2",
    categoryId: "1",
    amount: 12.5,
    date: "2026-09-04",
    description: "market",
  });
  expect((await db.loadBooks("ada"))?.expenses).toEqual([saved.expense]);
});

Deno.test("an Expense in an unknown Category is refused and nothing is saved", async () => {
  const db = await createTestStore();
  await seedBooks(db, "ada", booksWithGroceries());
  await seedBooks(db, "sam", {
    ...booksWithGroceries(),
    categories: [{ id: "9", name: "Rent", defaultLimit: 0, archived: false }],
  });

  await expect(addExpense(db, "ada", { ...market, categoryId: "missing" })).rejects.toThrow(
    UnknownCategoryError,
  );
  await expect(addExpense(db, "ada", { ...market, categoryId: "9" })).rejects.toThrow(
    UnknownCategoryError,
  );
  expect((await db.loadBooks("ada"))?.expenses ?? []).toEqual([]);
});

Deno.test("a non-positive Expense is refused and nothing is saved", async () => {
  const db = await createTestStore();
  await seedBooks(db, "ada", booksWithGroceries());

  await expect(addExpense(db, "ada", { ...market, amount: 0 })).rejects.toThrow(InvalidAmountError);
  expect((await db.loadBooks("ada"))?.expenses ?? []).toEqual([]);
});

Deno.test("editing an Expense replaces that row", async () => {
  const db = await createTestStore();
  await seedBooks(db, "ada", booksWithGroceries());
  const added = await addExpense(db, "ada", market);

  const saved = await editExpense(db, "ada", added.expense?.id ?? "", {
    categoryId: "1",
    amount: 3.2,
    date: "2026-09-05",
    description: "tram",
  });

  expect(saved.expense).toEqual({
    id: "2",
    categoryId: "1",
    amount: 3.2,
    date: "2026-09-05",
    description: "tram",
  });
  expect((await db.loadBooks("ada"))?.expenses).toEqual([saved.expense]);
});

Deno.test("editing a missing Expense is refused", async () => {
  const db = await createTestStore();
  await seedBooks(db, "ada", booksWithGroceries());

  await expect(editExpense(db, "ada", "nope", market)).rejects.toThrow(UnknownExpenseError);
});

Deno.test("deleting an Expense removes it", async () => {
  const db = await createTestStore();
  await seedBooks(db, "ada", booksWithGroceries());
  const added = await addExpense(db, "ada", market);

  await deleteExpense(db, "ada", added.expense?.id ?? "");

  expect((await db.loadBooks("ada"))?.expenses ?? []).toEqual([]);
});

Deno.test("deleting a missing Expense is refused", async () => {
  const db = await createTestStore();
  await seedBooks(db, "ada", booksWithGroceries());

  await expect(deleteExpense(db, "ada", "nope")).rejects.toThrow(UnknownExpenseError);
});

Deno.test("repeating an add with the same key returns the first Expense", async () => {
  const db = await createTestStore();
  await seedBooks(db, "ada", booksWithGroceries());

  const first = await addExpense(db, "ada", market, "key-1");
  const second = await addExpense(db, "ada", { ...market, amount: 99 }, "key-1");

  expect(second.expense).toEqual(first.expense);
  expect((await db.loadBooks("ada"))?.expenses).toEqual([first.expense]);
});

Deno.test("repeating a delete with the same key succeeds without an error", async () => {
  const db = await createTestStore();
  await seedBooks(db, "ada", booksWithGroceries());
  const added = await addExpense(db, "ada", market);
  const id = added.expense?.id ?? "";

  await deleteExpense(db, "ada", id, "key-del");
  await deleteExpense(db, "ada", id, "key-del");

  expect((await db.loadBooks("ada"))?.expenses ?? []).toEqual([]);
});

Deno.test("a pre-column idempotency key does not double-count an Expense", async () => {
  const db = await createTestStore();
  await seedBooks(db, "ada", booksWithGroceries());
  await db.transaction(async (tx) => {
    await tx.idempotency.save("ada", "legacy-key", "expense", null);
  });

  const replayed = await addExpense(db, "ada", market, "legacy-key");

  expect(replayed.expense).toBeNull();
  expect((await db.loadBooks("ada"))?.expenses ?? []).toEqual([]);
});

function booksWithGroceries() {
  return {
    categories: [{ id: "1", name: "Groceries", defaultLimit: 0, archived: false }],
    investmentCategories: [],
    expenses: [] as Expense[],
    investments: [],
    incomes: [],
    recurrent: [],
    limits: [],
    targets: [],
    disabledFeatures: [],
  };
}
