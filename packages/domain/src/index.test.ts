import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import {
  DuplicateCategoryError,
  InvalidAmountError,
  InvalidNameError,
  UnknownCategoryError,
  UnknownExpenseError,
  createLedger,
} from "./index.ts";

const ada = { id: "ada", email: "ada@example.com", timezone: "UTC" };

const packageRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

test("domain loads without HTTP, UI, or database I/O", async () => {
  await expect(import("./index.ts")).resolves.toBeTypeOf("object");
});

test("adding an Expense to a Category records it in this Month", () => {
  const ledger = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  const groceries = ledger.createExpenseCategory(ada, { name: "Groceries" });
  const expense = ledger.addExpense(ada, {
    categoryId: groceries.id,
    amount: 12.5,
    date: "2026-09-04",
    description: "market",
  });

  expect(ledger.snapshot(ada)).toEqual({
    month: { year: 2026, month: 9 },
    categories: [{ id: groceries.id, name: "Groceries" }],
    expenses: [
      {
        id: expense.id,
        categoryId: groceries.id,
        amount: 12.5,
        date: "2026-09-04",
        description: "market",
      },
    ],
  });
});

test("this Month lists only Expenses whose date falls in the User's calendar month", () => {
  const ledger = createLedger({ now: () => new Date("2026-08-31T22:30:00Z") });
  const berlin = { id: "berlin", email: "berlin@example.com", timezone: "Europe/Berlin" };
  const groceries = ledger.createExpenseCategory(berlin, { name: "Groceries" });
  ledger.addExpense(berlin, {
    categoryId: groceries.id,
    amount: 8,
    date: "2026-08-31",
    description: "august",
  });
  const september = ledger.addExpense(berlin, {
    categoryId: groceries.id,
    amount: 9,
    date: "2026-09-01",
    description: "september",
  });

  expect(ledger.snapshot(berlin).month).toEqual({ year: 2026, month: 9 });
  expect(ledger.snapshot(berlin).expenses).toEqual([
    {
      id: september.id,
      categoryId: groceries.id,
      amount: 9,
      date: "2026-09-01",
      description: "september",
    },
  ]);
});

test("an Expense must belong to an existing Expense Category on that User's books", () => {
  const ledger = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  const sam = { id: "sam", email: "sam@example.com", timezone: "UTC" };
  const sams = ledger.createExpenseCategory(sam, { name: "Rent" });

  expect(() =>
    ledger.addExpense(ada, {
      categoryId: "missing",
      amount: 4,
      date: "2026-09-04",
      description: "none",
    }),
  ).toThrow(UnknownCategoryError);
  expect(() =>
    ledger.addExpense(ada, {
      categoryId: sams.id,
      amount: 4,
      date: "2026-09-04",
      description: "none",
    }),
  ).toThrow(UnknownCategoryError);
  expect(ledger.snapshot(ada).expenses).toEqual([]);
});

test("the User can edit an Expense Category and an Expense, and delete an Expense", () => {
  const ledger = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  const groceries = ledger.createExpenseCategory(ada, { name: "Groceries" });
  const transit = ledger.createExpenseCategory(ada, { name: "Transit" });
  const expense = ledger.addExpense(ada, {
    categoryId: groceries.id,
    amount: 12.5,
    date: "2026-09-04",
    description: "market",
  });

  expect(ledger.editExpenseCategory(ada, groceries.id, { name: "Food" }).name).toBe("Food");
  const edited = ledger.editExpense(ada, expense.id, {
    categoryId: transit.id,
    amount: 3.2,
    date: "2026-09-05",
    description: "tram",
  });
  expect(edited).toEqual({
    id: expense.id,
    categoryId: transit.id,
    amount: 3.2,
    date: "2026-09-05",
    description: "tram",
  });
  expect(ledger.snapshot(ada)).toEqual({
    month: { year: 2026, month: 9 },
    categories: [
      { id: groceries.id, name: "Food" },
      { id: transit.id, name: "Transit" },
    ],
    expenses: [edited],
  });

  ledger.deleteExpense(ada, expense.id);
  expect(ledger.snapshot(ada).expenses).toEqual([]);
  expect(() => ledger.deleteExpense(ada, expense.id)).toThrow(UnknownExpenseError);
});

test("a blank Category name, duplicate name, or non-positive amount is refused", () => {
  const ledger = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  const groceries = ledger.createExpenseCategory(ada, { name: "Groceries" });

  expect(() => ledger.createExpenseCategory(ada, { name: "  " })).toThrow(InvalidNameError);
  expect(() => ledger.createExpenseCategory(ada, { name: "Groceries" })).toThrow(
    DuplicateCategoryError,
  );
  expect(() => ledger.editExpenseCategory(ada, groceries.id, { name: "" })).toThrow(
    InvalidNameError,
  );
  expect(() =>
    ledger.addExpense(ada, {
      categoryId: groceries.id,
      amount: 0,
      date: "2026-09-04",
      description: "zero",
    }),
  ).toThrow(InvalidAmountError);
  expect(() =>
    ledger.addExpense(ada, {
      categoryId: groceries.id,
      amount: -1,
      date: "2026-09-04",
      description: "negative",
    }),
  ).toThrow(InvalidAmountError);
  expect(ledger.snapshot(ada).expenses).toEqual([]);
});

test("domain has no HTTP, UI, or database I/O", () => {
  const pkg = JSON.parse(readFileSync(join(packageRoot, "package.json"), "utf8")) as {
    dependencies?: Record<string, string>;
  };
  expect(pkg.dependencies ?? {}).toEqual({});

  const httpUiOrDatabaseImport =
    /\bfrom\s+["'](?:node:(?:fs|http|https|net)|pg|postgres|react|react-dom|hono)["']/;
  for (const file of sourceFiles(join(packageRoot, "src"))) {
    expect(readFileSync(file, "utf8"), file).not.toMatch(httpUiOrDatabaseImport);
  }
});

function sourceFiles(dir: string): string[] {
  const files: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      files.push(...sourceFiles(path));
    } else if (name.endsWith(".ts") && !name.endsWith(".test.ts")) {
      files.push(path);
    }
  }
  return files;
}
