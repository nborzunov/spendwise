import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import {
  DuplicateCategoryError,
  InvalidAmountError,
  InvalidLimitError,
  InvalidNameError,
  UnknownCategoryError,
  UnknownExpenseError,
  UnknownIncomeError,
  createLedger,
} from "./index.ts";

const ada = { id: "ada", email: "ada@example.com", timezone: "UTC" };

const packageRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

test("domain loads without HTTP, UI, or database I/O", async () => {
  await expect(import("./index.ts")).resolves.toBeTypeOf("object");
});

test("Income 3000 and Expenses 2000 leave Remainder 1000 in this Month", () => {
  const ledger = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  const groceries = ledger.createExpenseCategory(ada, { name: "Groceries" });
  const income = ledger.addIncome(ada, {
    amount: 3000,
    date: "2026-09-04",
    description: "salary",
  });
  ledger.addExpense(ada, {
    categoryId: groceries.id,
    amount: 2000,
    date: "2026-09-04",
    description: "rent",
  });

  const snapshot = ledger.snapshot(ada);
  expect(snapshot.incomes).toEqual([
    {
      id: income.id,
      amount: 3000,
      date: "2026-09-04",
      description: "salary",
    },
  ]);
  expect(snapshot.incomes[0]).not.toHaveProperty("categoryId");
  expect(snapshot.remainder).toBe(1000);
});

test("the User can edit and delete Income", () => {
  const ledger = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  const income = ledger.addIncome(ada, {
    amount: 3000,
    date: "2026-09-04",
    description: "salary",
  });

  const edited = ledger.editIncome(ada, income.id, {
    amount: 2500,
    date: "2026-09-05",
    description: "bonus",
  });
  expect(edited).toEqual({
    id: income.id,
    amount: 2500,
    date: "2026-09-05",
    description: "bonus",
  });
  expect(edited).not.toHaveProperty("categoryId");
  expect(ledger.snapshot(ada).incomes).toEqual([edited]);
  expect(ledger.snapshot(ada).remainder).toBe(2500);

  ledger.deleteIncome(ada, income.id);
  expect(ledger.snapshot(ada).incomes).toEqual([]);
  expect(ledger.snapshot(ada).remainder).toBe(0);
  expect(() => ledger.deleteIncome(ada, income.id)).toThrow(UnknownIncomeError);
});

test("this Month lists only Income whose date falls in the User's calendar month", () => {
  const ledger = createLedger({ now: () => new Date("2026-08-31T22:30:00Z") });
  const berlin = { id: "berlin", email: "berlin@example.com", timezone: "Europe/Berlin" };
  ledger.addIncome(berlin, {
    amount: 800,
    date: "2026-08-31",
    description: "august",
  });
  const september = ledger.addIncome(berlin, {
    amount: 900,
    date: "2026-09-01",
    description: "september",
  });

  expect(ledger.snapshot(berlin).month).toEqual({ year: 2026, month: 9 });
  expect(ledger.snapshot(berlin).incomes).toEqual([
    {
      id: september.id,
      amount: 900,
      date: "2026-09-01",
      description: "september",
    },
  ]);
  expect(ledger.snapshot(berlin).remainder).toBe(900);
});

test("a non-positive Income amount is refused", () => {
  const ledger = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  expect(() =>
    ledger.addIncome(ada, {
      amount: 0,
      date: "2026-09-04",
      description: "zero",
    }),
  ).toThrow(InvalidAmountError);
  expect(() =>
    ledger.addIncome(ada, {
      amount: -1,
      date: "2026-09-04",
      description: "negative",
    }),
  ).toThrow(InvalidAmountError);
  expect(ledger.snapshot(ada).incomes).toEqual([]);
  expect(ledger.snapshot(ada).remainder).toBe(0);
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
    categories: [{ id: groceries.id, name: "Groceries", defaultLimit: 0 }],
    expenses: [
      {
        id: expense.id,
        categoryId: groceries.id,
        amount: 12.5,
        date: "2026-09-04",
        description: "market",
      },
    ],
    incomes: [],
    remainder: -12.5,
    limits: [{ categoryId: groceries.id, limit: 0, spent: 12.5, overspend: true }],
  });
});

test("an Expense Category has a default Limit the User can set", () => {
  const ledger = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  const groceries = ledger.createExpenseCategory(ada, { name: "Groceries", defaultLimit: 400 });

  expect(groceries).toEqual({ id: groceries.id, name: "Groceries", defaultLimit: 400 });
  expect(ledger.editExpenseCategory(ada, groceries.id, { name: "Food", defaultLimit: 500 })).toEqual({
    id: groceries.id,
    name: "Food",
    defaultLimit: 500,
  });
  expect(ledger.snapshot(ada).categories).toEqual([
    { id: groceries.id, name: "Food", defaultLimit: 500 },
  ]);
});

test("the first time a Month is used, it copies each Category's default Limit", () => {
  const ledger = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  const groceries = ledger.createExpenseCategory(ada, { name: "Groceries", defaultLimit: 400 });

  expect(ledger.snapshot(ada).limits).toEqual([
    { categoryId: groceries.id, limit: 400, spent: 0, overspend: false },
  ]);
});

test("changing a Category's default Limit does not rewrite a Month that already copied it", () => {
  let now = new Date("2026-06-15T10:00:00Z");
  const ledger = createLedger({ now: () => now });
  const groceries = ledger.createExpenseCategory(ada, { name: "Groceries", defaultLimit: 400 });
  expect(ledger.snapshot(ada).limits).toEqual([
    { categoryId: groceries.id, limit: 400, spent: 0, overspend: false },
  ]);

  ledger.editExpenseCategory(ada, groceries.id, { name: "Groceries", defaultLimit: 500 });
  expect(ledger.snapshot(ada).categories[0]?.defaultLimit).toBe(500);
  expect(ledger.snapshot(ada).limits).toEqual([
    { categoryId: groceries.id, limit: 400, spent: 0, overspend: false },
  ]);

  now = new Date("2026-09-04T10:00:00Z");
  expect(ledger.snapshot(ada).limits).toEqual([
    { categoryId: groceries.id, limit: 500, spent: 0, overspend: false },
  ]);

  now = new Date("2026-06-15T10:00:00Z");
  expect(ledger.snapshot(ada).limits).toEqual([
    { categoryId: groceries.id, limit: 400, spent: 0, overspend: false },
  ]);
});

test("the User can override this Month's Limit without changing the default", () => {
  let now = new Date("2026-09-04T10:00:00Z");
  const ledger = createLedger({ now: () => now });
  const groceries = ledger.createExpenseCategory(ada, { name: "Groceries", defaultLimit: 400 });
  ledger.setMonthLimit(ada, groceries.id, 350);

  expect(ledger.snapshot(ada).limits).toEqual([
    { categoryId: groceries.id, limit: 350, spent: 0, overspend: false },
  ]);
  expect(ledger.snapshot(ada).categories[0]?.defaultLimit).toBe(400);

  now = new Date("2026-10-04T10:00:00Z");
  expect(ledger.snapshot(ada).limits).toEqual([
    { categoryId: groceries.id, limit: 400, spent: 0, overspend: false },
  ]);
});

test("this Month shows overspend when Expenses in a Category exceed that Month's Limit", () => {
  const ledger = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  const groceries = ledger.createExpenseCategory(ada, { name: "Groceries", defaultLimit: 400 });
  const transit = ledger.createExpenseCategory(ada, { name: "Transit", defaultLimit: 50 });
  ledger.addExpense(ada, {
    categoryId: groceries.id,
    amount: 450,
    date: "2026-09-04",
    description: "market",
  });
  ledger.addExpense(ada, {
    categoryId: transit.id,
    amount: 50,
    date: "2026-09-04",
    description: "pass",
  });

  expect(ledger.snapshot(ada).limits).toEqual([
    { categoryId: groceries.id, limit: 400, spent: 450, overspend: true },
    { categoryId: transit.id, limit: 50, spent: 50, overspend: false },
  ]);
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
      { id: groceries.id, name: "Food", defaultLimit: 0 },
      { id: transit.id, name: "Transit", defaultLimit: 0 },
    ],
    expenses: [edited],
    incomes: [],
    remainder: -3.2,
    limits: [
      { categoryId: groceries.id, limit: 0, spent: 0, overspend: false },
      { categoryId: transit.id, limit: 0, spent: 3.2, overspend: true },
    ],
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

test("a negative Limit is refused", () => {
  const ledger = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  expect(() =>
    ledger.createExpenseCategory(ada, { name: "Groceries", defaultLimit: -1 }),
  ).toThrow(InvalidLimitError);

  const groceries = ledger.createExpenseCategory(ada, { name: "Groceries", defaultLimit: 400 });
  expect(() =>
    ledger.editExpenseCategory(ada, groceries.id, { name: "Groceries", defaultLimit: -1 }),
  ).toThrow(InvalidLimitError);
  expect(() => ledger.setMonthLimit(ada, groceries.id, -1)).toThrow(InvalidLimitError);
  expect(ledger.snapshot(ada).categories[0]?.defaultLimit).toBe(400);
  expect(ledger.snapshot(ada).limits[0]?.limit).toBe(400);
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
