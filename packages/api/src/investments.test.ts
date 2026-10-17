import type { Investment } from "@finance-tracker/domain";
import {
  InvalidAmountError,
  UnknownInvestmentCategoryError,
  UnknownInvestmentError,
} from "@finance-tracker/domain";
import { expect } from "jsr:@std/expect";
import { createTestStore } from "./test-store.ts";
import { seedBooks } from "./seed-books.ts";
import { addInvestment, deleteInvestment, editInvestment } from "./investments.ts";

const etf = {
  categoryId: "1",
  amount: 200,
  date: "2026-09-04",
  description: "VWCE",
};

Deno.test("adding an Investment records it against the Category", async () => {
  const db = await createTestStore();
  await seedBooks(db, "ada", booksWithEtfs());

  const saved = await addInvestment(db, "ada", etf);

  expect(saved.investment).toEqual({
    id: "2",
    categoryId: "1",
    amount: 200,
    date: "2026-09-04",
    description: "VWCE",
  });
  expect((await db.loadBooks("ada"))?.investments).toEqual([saved.investment]);
});

Deno.test("an Investment in an unknown Category is refused and nothing is saved", async () => {
  const db = await createTestStore();
  await seedBooks(db, "ada", booksWithEtfs());

  await expect(addInvestment(db, "ada", { ...etf, categoryId: "missing" })).rejects.toThrow(
    UnknownInvestmentCategoryError,
  );
  expect((await db.loadBooks("ada"))?.investments ?? []).toEqual([]);
});

Deno.test("a non-positive Investment is refused and nothing is saved", async () => {
  const db = await createTestStore();
  await seedBooks(db, "ada", booksWithEtfs());

  await expect(addInvestment(db, "ada", { ...etf, amount: 0 })).rejects.toThrow(InvalidAmountError);
  expect((await db.loadBooks("ada"))?.investments ?? []).toEqual([]);
});

Deno.test("editing an Investment replaces that row", async () => {
  const db = await createTestStore();
  await seedBooks(db, "ada", booksWithEtfs());
  const added = await addInvestment(db, "ada", etf);

  const saved = await editInvestment(db, "ada", added.investment?.id ?? "", {
    categoryId: "1",
    amount: 50,
    date: "2026-09-05",
    description: "top-up",
  });

  expect(saved.investment).toEqual({
    id: "2",
    categoryId: "1",
    amount: 50,
    date: "2026-09-05",
    description: "top-up",
  });
});

Deno.test("editing a missing Investment is refused", async () => {
  const db = await createTestStore();
  await seedBooks(db, "ada", booksWithEtfs());
  await expect(editInvestment(db, "ada", "nope", etf)).rejects.toThrow(UnknownInvestmentError);
});

Deno.test("deleting an Investment removes it", async () => {
  const db = await createTestStore();
  await seedBooks(db, "ada", booksWithEtfs());
  const added = await addInvestment(db, "ada", etf);
  await deleteInvestment(db, "ada", added.investment?.id ?? "");
  expect((await db.loadBooks("ada"))?.investments ?? []).toEqual([]);
});

Deno.test("repeating an add with the same key returns the first Investment", async () => {
  const db = await createTestStore();
  await seedBooks(db, "ada", booksWithEtfs());

  const first = await addInvestment(db, "ada", etf, "key-1");
  const second = await addInvestment(db, "ada", { ...etf, amount: 99 }, "key-1");

  expect(second.investment).toEqual(first.investment);
  expect((await db.loadBooks("ada"))?.investments).toEqual([first.investment]);
});

Deno.test("repeating a delete with the same key succeeds without an error", async () => {
  const db = await createTestStore();
  await seedBooks(db, "ada", booksWithEtfs());
  const added = await addInvestment(db, "ada", etf);
  const id = added.investment?.id ?? "";

  await deleteInvestment(db, "ada", id, "key-del");
  await deleteInvestment(db, "ada", id, "key-del");

  expect((await db.loadBooks("ada"))?.investments ?? []).toEqual([]);
});

function booksWithEtfs() {
  return {
    categories: [],
    investmentCategories: [{ id: "1", name: "ETFs", defaultTarget: 0, archived: false }],
    expenses: [],
    investments: [] as Investment[],
    incomes: [],
    recurrent: [],
    limits: [],
    targets: [],
    disabledFeatures: [],
  };
}
