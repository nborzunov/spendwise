import { expect } from "jsr:@std/expect";
import { join } from "jsr:@std/path";
import {
  DuplicateCategoryError,
  DuplicateInvestmentCategoryError,
  InvalidAmountError,
  InvalidLimitError,
  InvalidNameError,
  InvalidOpeningError,
  InvalidTargetError,
  UnknownCategoryError,
  UnknownExpenseError,
  UnknownIncomeError,
  UnknownInvestmentCategoryError,
  UnknownInvestmentError,
  UnknownFeatureError,
} from "./index.ts";
import { createBooksDriver } from "./test-books-driver.ts";

const ada = { id: "ada", email: "ada@example.com", timezone: "UTC" };

const packageRoot = join(import.meta.dirname!, "..");

Deno.test("domain loads without HTTP, UI, or database I/O", async () => {
  const domain = await import("./index.ts");
  expect(typeof domain).toBe("object");
});

Deno.test("Opening 2000 and Remainder 500 leave Closing 2500 in this Month", () => {
  const books = createBooksDriver({ now: () => new Date("2026-09-04T10:00:00Z") });
  const groceries = books.createExpenseCategory(ada, { name: "Groceries" });
  const etfs = books.createInvestmentCategory(ada, { name: "ETFs" });
  books.setOpening(ada, 2000);
  books.addIncome(ada, {
    amount: 3000,
    date: "2026-09-04",
    description: "salary",
  });
  books.addExpense(ada, {
    categoryId: groceries.id,
    amount: 2000,
    date: "2026-09-04",
    description: "rent",
  });
  books.addInvestment(ada, {
    categoryId: etfs.id,
    amount: 500,
    date: "2026-09-04",
    description: "index",
  });

  const snapshot = books.snapshot(ada);
  expect(snapshot.opening).toBe(2000);
  expect(snapshot.remainder).toBe(500);
  expect(snapshot.closing).toBe(2500);
});

Deno.test("skipping the first Opening leaves Cash at 0", () => {
  const books = createBooksDriver({ now: () => new Date("2026-09-04T10:00:00Z") });

  expect(books.snapshot(ada)).toMatchObject({ opening: 0, remainder: 0, closing: 0 });
});

Deno.test("the next Month's Opening is this Month's Closing", () => {
  let now = new Date("2026-09-04T10:00:00Z");
  const books = createBooksDriver({ now: () => now });
  books.setOpening(ada, 2000);
  books.addIncome(ada, {
    amount: 500,
    date: "2026-09-04",
    description: "salary",
  });
  expect(books.snapshot(ada)).toMatchObject({ opening: 2000, remainder: 500, closing: 2500 });

  now = new Date("2026-10-04T10:00:00Z");
  expect(books.snapshot(ada)).toMatchObject({ opening: 2500, remainder: 0, closing: 2500 });
});

Deno.test("snapshot of a named Month shows that Month's Transactions, not the current Month's", () => {
  const books = createBooksDriver({ now: () => new Date("2026-10-04T10:00:00Z") });
  const groceries = books.createExpenseCategory(ada, { name: "Groceries" });
  books.addExpense(ada, {
    categoryId: groceries.id,
    amount: 40,
    date: "2026-09-04",
    description: "market",
  });
  books.addExpense(ada, {
    categoryId: groceries.id,
    amount: 12,
    date: "2026-10-04",
    description: "bread",
  });

  expect(books.snapshot(ada).expenses.map((expense) => expense.description)).toEqual(["bread"]);
  expect(
    books.snapshot(ada, { year: 2026, month: 9 }).expenses.map((expense) => expense.description),
  ).toEqual(["market"]);
  expect(books.snapshot(ada, { year: 2026, month: 9 }).month).toEqual({ year: 2026, month: 9 });
  expect(books.snapshot(ada, { year: 2026, month: 9 }).opening).toBe(0);
  expect(books.snapshot(ada).opening).toBe(-40);
});

Deno.test("editing a Transaction in a past Month updates later Openings", () => {
  let now = new Date("2026-09-04T10:00:00Z");
  const books = createBooksDriver({ now: () => now });
  books.setOpening(ada, 2000);
  const income = books.addIncome(ada, {
    amount: 500,
    date: "2026-09-04",
    description: "salary",
  });

  now = new Date("2026-10-04T10:00:00Z");
  expect(books.snapshot(ada).opening).toBe(2500);

  books.editIncome(ada, income.id, {
    amount: 100,
    date: "2026-09-04",
    description: "salary",
  });
  expect(books.snapshot(ada).opening).toBe(2100);
});

Deno.test("deleting a Transaction in a past Month updates later Openings", () => {
  let now = new Date("2026-09-04T10:00:00Z");
  const books = createBooksDriver({ now: () => now });
  books.setOpening(ada, 2000);
  const income = books.addIncome(ada, {
    amount: 500,
    date: "2026-09-04",
    description: "salary",
  });

  now = new Date("2026-10-04T10:00:00Z");
  books.deleteIncome(ada, income.id);
  expect(books.snapshot(ada).opening).toBe(2000);
});

Deno.test("the first Opening can be set only in a Month with no earlier Transactions", () => {
  let now = new Date("2026-09-04T10:00:00Z");
  const books = createBooksDriver({ now: () => now });
  expect(books.snapshot(ada).canSetOpening).toBe(true);
  books.setOpening(ada, 2000);
  books.addIncome(ada, {
    amount: 500,
    date: "2026-09-04",
    description: "salary",
  });
  expect(books.snapshot(ada).canSetOpening).toBe(true);

  now = new Date("2026-10-04T10:00:00Z");
  expect(books.snapshot(ada).canSetOpening).toBe(false);
});

Deno.test("a negative Opening is refused", () => {
  const books = createBooksDriver({ now: () => new Date("2026-09-04T10:00:00Z") });
  expect(() => books.setOpening(ada, -1)).toThrow(InvalidOpeningError);
  expect(books.snapshot(ada).opening).toBe(0);
});

Deno.test("Features are on by default: Limits, Income, Investments, Cash, and Recurrent Income", () => {
  const books = createBooksDriver({ now: () => new Date("2026-09-04T10:00:00Z") });
  expect(books.snapshot(ada).features).toEqual([
    { id: "limits", name: "Limits", enabled: true },
    { id: "income", name: "Income", enabled: true },
    { id: "investments", name: "Investments", enabled: true },
    { id: "cash", name: "Cash", enabled: true },
    { id: "recurrentIncome", name: "Recurrent Income", enabled: true },
  ]);
});

Deno.test("turning Limits off means overspend does not apply until the Feature is on again", () => {
  const books = createBooksDriver({ now: () => new Date("2026-09-04T10:00:00Z") });
  const groceries = books.createExpenseCategory(ada, { name: "Groceries", defaultLimit: 400 });
  books.addExpense(ada, {
    categoryId: groceries.id,
    amount: 450,
    date: "2026-09-04",
    description: "market",
  });
  expect(books.snapshot(ada).limits).toEqual([
    { categoryId: groceries.id, limit: 400, spent: 450, overspend: true },
  ]);

  books.setFeature(ada, "limits", false);
  expect(books.snapshot(ada).features).toEqual([
    { id: "limits", name: "Limits", enabled: false },
    { id: "income", name: "Income", enabled: true },
    { id: "investments", name: "Investments", enabled: true },
    { id: "cash", name: "Cash", enabled: true },
    { id: "recurrentIncome", name: "Recurrent Income", enabled: true },
  ]);
  expect(books.snapshot(ada).limits).toEqual([]);
  expect(books.snapshot(ada).expenses).toHaveLength(1);

  books.setFeature(ada, "limits", true);
  expect(books.snapshot(ada).limits).toEqual([
    { categoryId: groceries.id, limit: 400, spent: 450, overspend: true },
  ]);
});

Deno.test("turning Income off means Income and Remainder do not apply until the Feature is on again", () => {
  const books = createBooksDriver({ now: () => new Date("2026-09-04T10:00:00Z") });
  const groceries = books.createExpenseCategory(ada, { name: "Groceries" });
  books.addIncome(ada, {
    amount: 3000,
    date: "2026-09-04",
    description: "salary",
  });
  books.addExpense(ada, {
    categoryId: groceries.id,
    amount: 2000,
    date: "2026-09-04",
    description: "rent",
  });
  expect(books.snapshot(ada)).toMatchObject({ remainder: 1000, closing: 1000 });
  expect(books.snapshot(ada).incomes).toHaveLength(1);

  books.setFeature(ada, "income", false);
  expect(books.snapshot(ada).incomes).toEqual([]);
  expect(books.snapshot(ada).expenses).toHaveLength(1);
  expect(books.snapshot(ada)).toMatchObject({ remainder: -2000, closing: -2000 });

  books.setFeature(ada, "income", true);
  expect(books.snapshot(ada).incomes).toHaveLength(1);
  expect(books.snapshot(ada)).toMatchObject({ remainder: 1000, closing: 1000 });
});

Deno.test("turning Investments off means they do not change Remainder until the Feature is on again", () => {
  const books = createBooksDriver({ now: () => new Date("2026-09-04T10:00:00Z") });
  const groceries = books.createExpenseCategory(ada, { name: "Groceries" });
  const etfs = books.createInvestmentCategory(ada, { name: "ETFs", defaultTarget: 500 });
  books.addIncome(ada, {
    amount: 3000,
    date: "2026-09-04",
    description: "salary",
  });
  books.addExpense(ada, {
    categoryId: groceries.id,
    amount: 2000,
    date: "2026-09-04",
    description: "rent",
  });
  books.addInvestment(ada, {
    categoryId: etfs.id,
    amount: 500,
    date: "2026-09-04",
    description: "index",
  });
  expect(books.snapshot(ada).remainder).toBe(500);
  expect(books.snapshot(ada).targets).toEqual([
    { categoryId: etfs.id, target: 500, invested: 500, success: true },
  ]);

  books.setFeature(ada, "investments", false);
  expect(books.snapshot(ada).investments).toEqual([]);
  expect(books.snapshot(ada).investmentCategories).toEqual([]);
  expect(books.snapshot(ada).targets).toEqual([]);
  expect(books.snapshot(ada).remainder).toBe(1000);

  books.setFeature(ada, "investments", true);
  expect(books.snapshot(ada).remainder).toBe(500);
  expect(books.snapshot(ada).investments).toHaveLength(1);
  expect(books.snapshot(ada).targets).toEqual([
    { categoryId: etfs.id, target: 500, invested: 500, success: true },
  ]);
});

Deno.test("turning Cash off means Opening and Closing do not apply until the Feature is on again", () => {
  const books = createBooksDriver({ now: () => new Date("2026-09-04T10:00:00Z") });
  books.setOpening(ada, 2000);
  books.addIncome(ada, {
    amount: 500,
    date: "2026-09-04",
    description: "salary",
  });
  expect(books.snapshot(ada)).toMatchObject({
    opening: 2000,
    remainder: 500,
    closing: 2500,
    canSetOpening: true,
  });

  books.setFeature(ada, "cash", false);
  expect(books.snapshot(ada).features).toEqual([
    { id: "limits", name: "Limits", enabled: true },
    { id: "income", name: "Income", enabled: true },
    { id: "investments", name: "Investments", enabled: true },
    { id: "cash", name: "Cash", enabled: false },
    { id: "recurrentIncome", name: "Recurrent Income", enabled: true },
  ]);
  expect(books.snapshot(ada).canSetOpening).toBe(false);

  books.setFeature(ada, "cash", true);
  expect(books.snapshot(ada)).toMatchObject({
    opening: 2000,
    remainder: 500,
    closing: 2500,
    canSetOpening: true,
  });
});

Deno.test("Expense Categories, Expenses, Month, and Auth are not Features and cannot be turned off", () => {
  const books = createBooksDriver({ now: () => new Date("2026-09-04T10:00:00Z") });
  const groceries = books.createExpenseCategory(ada, { name: "Groceries" });
  books.addExpense(ada, {
    categoryId: groceries.id,
    amount: 12,
    date: "2026-09-04",
    description: "market",
  });

  expect(books.snapshot(ada).features.map((feature) => feature.id)).toEqual([
    "limits",
    "income",
    "investments",
    "cash",
    "recurrentIncome",
  ]);
  expect(() => books.setFeature(ada, "auth", false)).toThrow(UnknownFeatureError);
  expect(() => books.setFeature(ada, "expenses", false)).toThrow(UnknownFeatureError);
  expect(() => books.setFeature(ada, "expenseCategories", false)).toThrow(UnknownFeatureError);
  expect(() => books.setFeature(ada, "month", false)).toThrow(UnknownFeatureError);
  expect(books.snapshot(ada).categories).toHaveLength(1);
  expect(books.snapshot(ada).expenses).toHaveLength(1);
  expect(books.snapshot(ada).month).toEqual({ year: 2026, month: 9 });
});

Deno.test("Income 3000, Expenses 2000, and Investments 500 leave Remainder 500 in this Month", () => {
  const books = createBooksDriver({ now: () => new Date("2026-09-04T10:00:00Z") });
  const groceries = books.createExpenseCategory(ada, { name: "Groceries" });
  const etfs = books.createInvestmentCategory(ada, { name: "ETFs" });
  books.addIncome(ada, {
    amount: 3000,
    date: "2026-09-04",
    description: "salary",
  });
  books.addExpense(ada, {
    categoryId: groceries.id,
    amount: 2000,
    date: "2026-09-04",
    description: "rent",
  });
  const investment = books.addInvestment(ada, {
    categoryId: etfs.id,
    amount: 500,
    date: "2026-09-04",
    description: "index",
  });

  const snapshot = books.snapshot(ada);
  expect(snapshot.investments).toEqual([
    {
      id: investment.id,
      categoryId: etfs.id,
      amount: 500,
      date: "2026-09-04",
      description: "index",
    },
  ]);
  expect(snapshot.remainder).toBe(500);
});

Deno.test("an Investment Category has a default Target the User can set", () => {
  const books = createBooksDriver({ now: () => new Date("2026-09-04T10:00:00Z") });
  const etfs = books.createInvestmentCategory(ada, { name: "ETFs", defaultTarget: 500 });

  expect(etfs).toEqual({ id: etfs.id, name: "ETFs", defaultTarget: 500, archived: false });
  expect(
    books.editInvestmentCategory(ada, etfs.id, { name: "Index funds", defaultTarget: 600 }),
  ).toEqual({
    id: etfs.id,
    name: "Index funds",
    defaultTarget: 600,
    archived: false,
  });
  expect(books.snapshot(ada).investmentCategories).toEqual([
    { id: etfs.id, name: "Index funds", defaultTarget: 600, archived: false },
  ]);
});

Deno.test("the first time a Month is used, it copies each Investment Category's default Target", () => {
  const books = createBooksDriver({ now: () => new Date("2026-09-04T10:00:00Z") });
  const etfs = books.createInvestmentCategory(ada, { name: "ETFs", defaultTarget: 500 });

  expect(books.snapshot(ada).targets).toEqual([
    { categoryId: etfs.id, target: 500, invested: 0, success: false },
  ]);
});

Deno.test("changing an Investment Category's default Target does not rewrite a Month that already copied it", () => {
  let now = new Date("2026-06-15T10:00:00Z");
  const books = createBooksDriver({ now: () => now });
  const etfs = books.createInvestmentCategory(ada, { name: "ETFs", defaultTarget: 500 });
  expect(books.snapshot(ada).targets).toEqual([
    { categoryId: etfs.id, target: 500, invested: 0, success: false },
  ]);

  books.editInvestmentCategory(ada, etfs.id, { name: "ETFs", defaultTarget: 700 });
  expect(books.snapshot(ada).investmentCategories[0]?.defaultTarget).toBe(700);
  expect(books.snapshot(ada).targets).toEqual([
    { categoryId: etfs.id, target: 500, invested: 0, success: false },
  ]);

  now = new Date("2026-09-04T10:00:00Z");
  expect(books.snapshot(ada).targets).toEqual([
    { categoryId: etfs.id, target: 700, invested: 0, success: false },
  ]);

  now = new Date("2026-06-15T10:00:00Z");
  expect(books.snapshot(ada).targets).toEqual([
    { categoryId: etfs.id, target: 500, invested: 0, success: false },
  ]);
});

Deno.test("meeting or exceeding a Target is success, not overspend", () => {
  const books = createBooksDriver({ now: () => new Date("2026-09-04T10:00:00Z") });
  const etfs = books.createInvestmentCategory(ada, { name: "ETFs", defaultTarget: 500 });

  books.addInvestment(ada, {
    categoryId: etfs.id,
    amount: 500,
    date: "2026-09-04",
    description: "index",
  });
  expect(books.snapshot(ada).targets).toEqual([
    { categoryId: etfs.id, target: 500, invested: 500, success: true },
  ]);
  expect(books.snapshot(ada).targets[0]).not.toHaveProperty("overspend");

  books.addInvestment(ada, {
    categoryId: etfs.id,
    amount: 100,
    date: "2026-09-05",
    description: "more",
  });
  expect(books.snapshot(ada).targets).toEqual([
    { categoryId: etfs.id, target: 500, invested: 600, success: true },
  ]);
});

Deno.test("a Target of zero, or nothing invested, is neither success nor failure", () => {
  const books = createBooksDriver({ now: () => new Date("2026-09-04T10:00:00Z") });
  const etfs = books.createInvestmentCategory(ada, { name: "ETFs", defaultTarget: 500 });
  const crypto = books.createInvestmentCategory(ada, { name: "Crypto", defaultTarget: 0 });

  expect(books.snapshot(ada).targets).toEqual([
    { categoryId: etfs.id, target: 500, invested: 0, success: false },
    { categoryId: crypto.id, target: 0, invested: 0, success: false },
  ]);
  expect(books.snapshot(ada).targets[0]).not.toHaveProperty("overspend");
});

Deno.test("the User can edit an Investment", () => {
  const books = createBooksDriver({ now: () => new Date("2026-09-04T10:00:00Z") });
  const etfs = books.createInvestmentCategory(ada, { name: "ETFs" });
  const crypto = books.createInvestmentCategory(ada, { name: "Crypto" });
  const investment = books.addInvestment(ada, {
    categoryId: etfs.id,
    amount: 500,
    date: "2026-09-04",
    description: "index",
  });

  const edited = books.editInvestment(ada, investment.id, {
    categoryId: crypto.id,
    amount: 200,
    date: "2026-09-05",
    description: "btc",
  });
  expect(edited).toEqual({
    id: investment.id,
    categoryId: crypto.id,
    amount: 200,
    date: "2026-09-05",
    description: "btc",
  });
  expect(books.snapshot(ada).investments).toEqual([edited]);
  expect(books.snapshot(ada).remainder).toBe(-200);
});

Deno.test("the User can delete an Investment", () => {
  const books = createBooksDriver({ now: () => new Date("2026-09-04T10:00:00Z") });
  const etfs = books.createInvestmentCategory(ada, { name: "ETFs" });
  const investment = books.addInvestment(ada, {
    categoryId: etfs.id,
    amount: 500,
    date: "2026-09-04",
    description: "index",
  });

  books.deleteInvestment(ada, investment.id);
  expect(books.snapshot(ada).investments).toEqual([]);
  expect(books.snapshot(ada).remainder).toBe(0);
  expect(() => books.deleteInvestment(ada, investment.id)).toThrow(UnknownInvestmentError);
});

Deno.test("an Investment must belong to an existing Investment Category on that User's books", () => {
  const books = createBooksDriver({ now: () => new Date("2026-09-04T10:00:00Z") });
  const sam = { id: "sam", email: "sam@example.com", timezone: "UTC" };
  const groceries = books.createExpenseCategory(ada, { name: "Groceries" });
  const sams = books.createInvestmentCategory(sam, { name: "ETFs" });

  expect(() =>
    books.addInvestment(ada, {
      categoryId: "missing",
      amount: 4,
      date: "2026-09-04",
      description: "none",
    }),
  ).toThrow(UnknownInvestmentCategoryError);
  expect(() =>
    books.addInvestment(ada, {
      categoryId: groceries.id,
      amount: 4,
      date: "2026-09-04",
      description: "none",
    }),
  ).toThrow(UnknownInvestmentCategoryError);
  expect(() =>
    books.addInvestment(ada, {
      categoryId: sams.id,
      amount: 4,
      date: "2026-09-04",
      description: "none",
    }),
  ).toThrow(UnknownInvestmentCategoryError);
  expect(books.snapshot(ada).investments).toEqual([]);
});

Deno.test("this Month lists only Investments whose date falls in the User's calendar month", () => {
  const books = createBooksDriver({ now: () => new Date("2026-08-31T22:30:00Z") });
  const berlin = { id: "berlin", email: "berlin@example.com", timezone: "Europe/Berlin" };
  const etfs = books.createInvestmentCategory(berlin, { name: "ETFs" });
  books.addInvestment(berlin, {
    categoryId: etfs.id,
    amount: 8,
    date: "2026-08-31",
    description: "august",
  });
  const september = books.addInvestment(berlin, {
    categoryId: etfs.id,
    amount: 9,
    date: "2026-09-01",
    description: "september",
  });

  expect(books.snapshot(berlin).month).toEqual({ year: 2026, month: 9 });
  expect(books.snapshot(berlin).investments).toEqual([
    {
      id: september.id,
      categoryId: etfs.id,
      amount: 9,
      date: "2026-09-01",
      description: "september",
    },
  ]);
});

Deno.test("a blank Investment Category name is refused", () => {
  const books = createBooksDriver({ now: () => new Date("2026-09-04T10:00:00Z") });
  const etfs = books.createInvestmentCategory(ada, { name: "ETFs" });

  expect(() => books.createInvestmentCategory(ada, { name: "  " })).toThrow(InvalidNameError);
  expect(() => books.editInvestmentCategory(ada, etfs.id, { name: "" })).toThrow(InvalidNameError);
  expect(books.snapshot(ada).investmentCategories.map((category) => category.name)).toEqual([
    "ETFs",
  ]);
});

Deno.test("a duplicate Investment Category name is refused", () => {
  const books = createBooksDriver({ now: () => new Date("2026-09-04T10:00:00Z") });
  books.createInvestmentCategory(ada, { name: "ETFs" });

  expect(() => books.createInvestmentCategory(ada, { name: "ETFs" })).toThrow(
    DuplicateInvestmentCategoryError,
  );
  expect(books.snapshot(ada).investmentCategories).toHaveLength(1);
});

Deno.test("a non-positive Investment is refused", () => {
  const books = createBooksDriver({ now: () => new Date("2026-09-04T10:00:00Z") });
  const etfs = books.createInvestmentCategory(ada, { name: "ETFs" });

  expect(() =>
    books.addInvestment(ada, {
      categoryId: etfs.id,
      amount: 0,
      date: "2026-09-04",
      description: "zero",
    }),
  ).toThrow(InvalidAmountError);
  expect(() =>
    books.addInvestment(ada, {
      categoryId: etfs.id,
      amount: -1,
      date: "2026-09-04",
      description: "negative",
    }),
  ).toThrow(InvalidAmountError);
  expect(books.snapshot(ada).investments).toEqual([]);
});

Deno.test("a negative Target is refused", () => {
  const books = createBooksDriver({ now: () => new Date("2026-09-04T10:00:00Z") });
  expect(() =>
    books.createInvestmentCategory(ada, { name: "ETFs", defaultTarget: -1 }),
  ).toThrow(InvalidTargetError);

  const etfs = books.createInvestmentCategory(ada, { name: "ETFs", defaultTarget: 500 });
  expect(() =>
    books.editInvestmentCategory(ada, etfs.id, { name: "ETFs", defaultTarget: -1 }),
  ).toThrow(InvalidTargetError);
  expect(books.snapshot(ada).investmentCategories[0]?.defaultTarget).toBe(500);
  expect(books.snapshot(ada).targets[0]?.target).toBe(500);
});

Deno.test("Income 3000 and Expenses 2000 leave Remainder 1000 in this Month", () => {
  const books = createBooksDriver({ now: () => new Date("2026-09-04T10:00:00Z") });
  const groceries = books.createExpenseCategory(ada, { name: "Groceries" });
  const income = books.addIncome(ada, {
    amount: 3000,
    date: "2026-09-04",
    description: "salary",
  });
  books.addExpense(ada, {
    categoryId: groceries.id,
    amount: 2000,
    date: "2026-09-04",
    description: "rent",
  });

  const snapshot = books.snapshot(ada);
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

Deno.test("the User can edit an Income", () => {
  const books = createBooksDriver({ now: () => new Date("2026-09-04T10:00:00Z") });
  const income = books.addIncome(ada, {
    amount: 3000,
    date: "2026-09-04",
    description: "salary",
  });

  const edited = books.editIncome(ada, income.id, {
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
  expect(books.snapshot(ada).incomes).toEqual([edited]);
  expect(books.snapshot(ada).remainder).toBe(2500);
});

Deno.test("the User can delete an Income", () => {
  const books = createBooksDriver({ now: () => new Date("2026-09-04T10:00:00Z") });
  const income = books.addIncome(ada, {
    amount: 3000,
    date: "2026-09-04",
    description: "salary",
  });

  books.deleteIncome(ada, income.id);
  expect(books.snapshot(ada).incomes).toEqual([]);
  expect(books.snapshot(ada).remainder).toBe(0);
  expect(() => books.deleteIncome(ada, income.id)).toThrow(UnknownIncomeError);
});

Deno.test("this Month lists only Income whose date falls in the User's calendar month", () => {
  const books = createBooksDriver({ now: () => new Date("2026-08-31T22:30:00Z") });
  const berlin = { id: "berlin", email: "berlin@example.com", timezone: "Europe/Berlin" };
  books.addIncome(berlin, {
    amount: 800,
    date: "2026-08-31",
    description: "august",
  });
  const september = books.addIncome(berlin, {
    amount: 900,
    date: "2026-09-01",
    description: "september",
  });

  expect(books.snapshot(berlin).month).toEqual({ year: 2026, month: 9 });
  expect(books.snapshot(berlin).incomes).toEqual([
    {
      id: september.id,
      amount: 900,
      date: "2026-09-01",
      description: "september",
    },
  ]);
  expect(books.snapshot(berlin).remainder).toBe(900);
});

Deno.test("a recurrent Income of 3000 appears in this Month without a one-off capture", () => {
  const books = createBooksDriver({ now: () => new Date("2026-09-04T10:00:00Z") });
  books.setRecurrentIncome(ada, { amount: 3000, description: "salary" });

  const snapshot = books.snapshot(ada);
  expect(snapshot.recurrentIncome).toEqual({ amount: 3000, description: "salary" });
  expect(snapshot.incomes).toEqual([
    { id: expect.any(String), amount: 3000, date: "2026-09-01", description: "salary" },
  ]);
  expect(snapshot.remainder).toBe(3000);
});

Deno.test("the next Month shows the recurrent Income without setting it again", () => {
  let now = new Date("2026-09-04T10:00:00Z");
  const books = createBooksDriver({ now: () => now });
  books.setRecurrentIncome(ada, { amount: 3000, description: "salary" });

  now = new Date("2026-10-04T10:00:00Z");
  const snapshot = books.snapshot(ada);
  expect(snapshot.incomes).toEqual([
    { id: expect.any(String), amount: 3000, date: "2026-10-01", description: "salary" },
  ]);
  expect(snapshot).toMatchObject({ opening: 3000, remainder: 3000, closing: 6000 });
});

Deno.test("stopping a recurrent Income keeps prior Months in Opening", () => {
  let now = new Date("2026-09-04T10:00:00Z");
  const books = createBooksDriver({ now: () => now });
  books.setRecurrentIncome(ada, { amount: 3000, description: "salary" });

  now = new Date("2026-10-04T10:00:00Z");
  expect(books.snapshot(ada)).toMatchObject({ opening: 3000, remainder: 3000, closing: 6000 });

  books.clearRecurrentIncome(ada);
  expect(books.snapshot(ada).recurrentIncome).toBeNull();
  expect(books.snapshot(ada).incomes).toEqual([]);
  expect(books.snapshot(ada)).toMatchObject({ opening: 3000, remainder: 0, closing: 3000 });
});

Deno.test("changing a recurrent Income in the same Month replaces the amount", () => {
  const books = createBooksDriver({ now: () => new Date("2026-09-04T10:00:00Z") });
  books.setRecurrentIncome(ada, { amount: 3000, description: "salary" });

  expect(books.setRecurrentIncome(ada, { amount: 3500, description: "pay" })).toEqual({
    amount: 3500,
    description: "pay",
  });
  expect(books.snapshot(ada).incomes).toEqual([
    { id: expect.any(String), amount: 3500, date: "2026-09-01", description: "pay" },
  ]);
  expect(books.snapshot(ada).remainder).toBe(3500);
});

Deno.test("stopping a recurrent Income removes it from this Month", () => {
  const books = createBooksDriver({ now: () => new Date("2026-09-04T10:00:00Z") });
  books.setRecurrentIncome(ada, { amount: 3000, description: "salary" });

  books.clearRecurrentIncome(ada);
  expect(books.snapshot(ada).recurrentIncome).toBeNull();
  expect(books.snapshot(ada).incomes).toEqual([]);
  expect(books.snapshot(ada).remainder).toBe(0);
});

Deno.test("turning Recurrent Income off means scheduled Income does not apply; one-off Income still works", () => {
  const books = createBooksDriver({ now: () => new Date("2026-09-04T10:00:00Z") });
  books.setRecurrentIncome(ada, { amount: 3000, description: "salary" });
  const gift = books.addIncome(ada, {
    amount: 200,
    date: "2026-09-04",
    description: "gift",
  });
  expect(books.snapshot(ada).remainder).toBe(3200);
  expect(books.snapshot(ada).incomes).toHaveLength(2);

  books.setFeature(ada, "recurrentIncome", false);
  expect(books.snapshot(ada).recurrentIncome).toBeNull();
  expect(books.snapshot(ada).incomes).toEqual([
    {
      id: gift.id,
      amount: 200,
      date: "2026-09-04",
      description: "gift",
    },
  ]);
  expect(books.snapshot(ada).remainder).toBe(200);

  books.setFeature(ada, "recurrentIncome", true);
  expect(books.snapshot(ada).recurrentIncome).toEqual({ amount: 3000, description: "salary" });
  expect(books.snapshot(ada).incomes).toHaveLength(2);
  expect(books.snapshot(ada).remainder).toBe(3200);
});

Deno.test("turning Income off does not clear the recurrent Income rule", () => {
  const books = createBooksDriver({ now: () => new Date("2026-09-04T10:00:00Z") });
  books.setRecurrentIncome(ada, { amount: 3000, description: "salary" });
  books.setFeature(ada, "income", false);
  expect(books.snapshot(ada).incomes).toEqual([]);
  expect(books.snapshot(ada).remainder).toBe(0);
  expect(books.snapshot(ada).recurrentIncome).toEqual({ amount: 3000, description: "salary" });

  books.setFeature(ada, "income", true);
  expect(books.snapshot(ada).remainder).toBe(3000);
  expect(books.snapshot(ada).recurrentIncome).toEqual({ amount: 3000, description: "salary" });
});

Deno.test("a non-positive recurrent Income amount is refused", () => {
  const books = createBooksDriver({ now: () => new Date("2026-09-04T10:00:00Z") });
  expect(() => books.setRecurrentIncome(ada, { amount: 0, description: "zero" })).toThrow(
    InvalidAmountError,
  );
  expect(() => books.setRecurrentIncome(ada, { amount: -1, description: "negative" })).toThrow(
    InvalidAmountError,
  );
  expect(books.snapshot(ada).recurrentIncome).toBeNull();
  expect(books.snapshot(ada).incomes).toEqual([]);
  expect(books.snapshot(ada).remainder).toBe(0);
});

Deno.test("a non-positive Income amount is refused", () => {
  const books = createBooksDriver({ now: () => new Date("2026-09-04T10:00:00Z") });
  expect(() =>
    books.addIncome(ada, {
      amount: 0,
      date: "2026-09-04",
      description: "zero",
    }),
  ).toThrow(InvalidAmountError);
  expect(() =>
    books.addIncome(ada, {
      amount: -1,
      date: "2026-09-04",
      description: "negative",
    }),
  ).toThrow(InvalidAmountError);
  expect(books.snapshot(ada).incomes).toEqual([]);
  expect(books.snapshot(ada).remainder).toBe(0);
});

Deno.test("adding an Expense to a Category records it in this Month", () => {
  const books = createBooksDriver({ now: () => new Date("2026-09-04T10:00:00Z") });
  const groceries = books.createExpenseCategory(ada, { name: "Groceries" });
  const expense = books.addExpense(ada, {
    categoryId: groceries.id,
    amount: 12.5,
    date: "2026-09-04",
    description: "market",
  });

  expect(books.snapshot(ada)).toEqual({
    month: { year: 2026, month: 9 },
    categories: [{ id: groceries.id, name: "Groceries", defaultLimit: 0, archived: false }],
    investmentCategories: [],
    archivedCategories: [],
    archivedInvestmentCategories: [],
    expenses: [
      {
        id: expense.id,
        categoryId: groceries.id,
        amount: 12.5,
        date: "2026-09-04",
        description: "market",
      },
    ],
    investments: [],
    incomes: [],
    recurrentIncome: null,
    opening: 0,
    remainder: -12.5,
    closing: -12.5,
    canSetOpening: true,
    openingSet: false,
    limits: [{ categoryId: groceries.id, limit: 0, spent: 12.5, overspend: true }],
    targets: [],
    features: [
      { id: "limits", name: "Limits", enabled: true },
      { id: "income", name: "Income", enabled: true },
      { id: "investments", name: "Investments", enabled: true },
      { id: "cash", name: "Cash", enabled: true },
      { id: "recurrentIncome", name: "Recurrent Income", enabled: true },
    ],
  });
});

Deno.test("an Expense Category has a default Limit the User can set", () => {
  const books = createBooksDriver({ now: () => new Date("2026-09-04T10:00:00Z") });
  const groceries = books.createExpenseCategory(ada, { name: "Groceries", defaultLimit: 400 });

  expect(groceries).toEqual({
    id: groceries.id,
    name: "Groceries",
    defaultLimit: 400,
    archived: false,
  });
  expect(books.editExpenseCategory(ada, groceries.id, { name: "Food", defaultLimit: 500 })).toEqual({
    id: groceries.id,
    name: "Food",
    defaultLimit: 500,
    archived: false,
  });
  expect(books.snapshot(ada).categories).toEqual([
    { id: groceries.id, name: "Food", defaultLimit: 500, archived: false },
  ]);
});

Deno.test("the first time a Month is used, it copies each Category's default Limit", () => {
  const books = createBooksDriver({ now: () => new Date("2026-09-04T10:00:00Z") });
  const groceries = books.createExpenseCategory(ada, { name: "Groceries", defaultLimit: 400 });

  expect(books.snapshot(ada).limits).toEqual([
    { categoryId: groceries.id, limit: 400, spent: 0, overspend: false },
  ]);
});

Deno.test("changing a Category's default Limit does not rewrite a Month that already copied it", () => {
  let now = new Date("2026-06-15T10:00:00Z");
  const books = createBooksDriver({ now: () => now });
  const groceries = books.createExpenseCategory(ada, { name: "Groceries", defaultLimit: 400 });
  expect(books.snapshot(ada).limits).toEqual([
    { categoryId: groceries.id, limit: 400, spent: 0, overspend: false },
  ]);

  books.editExpenseCategory(ada, groceries.id, { name: "Groceries", defaultLimit: 500 });
  expect(books.snapshot(ada).categories[0]?.defaultLimit).toBe(500);
  expect(books.snapshot(ada).limits).toEqual([
    { categoryId: groceries.id, limit: 400, spent: 0, overspend: false },
  ]);

  now = new Date("2026-09-04T10:00:00Z");
  expect(books.snapshot(ada).limits).toEqual([
    { categoryId: groceries.id, limit: 500, spent: 0, overspend: false },
  ]);

  now = new Date("2026-06-15T10:00:00Z");
  expect(books.snapshot(ada).limits).toEqual([
    { categoryId: groceries.id, limit: 400, spent: 0, overspend: false },
  ]);
});

Deno.test("the User can override this Month's Limit without changing the default", () => {
  let now = new Date("2026-09-04T10:00:00Z");
  const books = createBooksDriver({ now: () => now });
  const groceries = books.createExpenseCategory(ada, { name: "Groceries", defaultLimit: 400 });
  books.setMonthLimit(ada, groceries.id, 350);

  expect(books.snapshot(ada).limits).toEqual([
    { categoryId: groceries.id, limit: 350, spent: 0, overspend: false },
  ]);
  expect(books.snapshot(ada).categories[0]?.defaultLimit).toBe(400);

  now = new Date("2026-10-04T10:00:00Z");
  expect(books.snapshot(ada).limits).toEqual([
    { categoryId: groceries.id, limit: 400, spent: 0, overspend: false },
  ]);
});

Deno.test("the User can override this Month's Target without changing the default", () => {
  let now = new Date("2026-09-04T10:00:00Z");
  const books = createBooksDriver({ now: () => now });
  const etfs = books.createInvestmentCategory(ada, { name: "ETFs", defaultTarget: 500 });
  books.setMonthTarget(ada, etfs.id, 350);

  expect(books.snapshot(ada).targets).toEqual([
    { categoryId: etfs.id, target: 350, invested: 0, success: false },
  ]);
  expect(books.snapshot(ada).investmentCategories[0]?.defaultTarget).toBe(500);

  now = new Date("2026-10-04T10:00:00Z");
  expect(books.snapshot(ada).targets).toEqual([
    { categoryId: etfs.id, target: 500, invested: 0, success: false },
  ]);
});

Deno.test("this Month's Limit can be set for a named Month", () => {
  const books = createBooksDriver({ now: () => new Date("2026-10-04T10:00:00Z") });
  const groceries = books.createExpenseCategory(ada, { name: "Groceries", defaultLimit: 400 });
  books.setMonthLimit(ada, groceries.id, 350, { year: 2026, month: 9 });

  expect(books.snapshot(ada, { year: 2026, month: 9 }).limits[0]?.limit).toBe(350);
  expect(books.snapshot(ada).limits[0]?.limit).toBe(400);
});

Deno.test("this Month's Target can be set for a named Month", () => {
  const books = createBooksDriver({ now: () => new Date("2026-10-04T10:00:00Z") });
  const etfs = books.createInvestmentCategory(ada, { name: "ETFs", defaultTarget: 500 });
  books.setMonthTarget(ada, etfs.id, 200, { year: 2026, month: 9 });

  expect(books.snapshot(ada, { year: 2026, month: 9 }).targets[0]?.target).toBe(200);
  expect(books.snapshot(ada).targets[0]?.target).toBe(500);
});

Deno.test("this Month shows overspend when Expenses in a Category exceed that Month's Limit", () => {
  const books = createBooksDriver({ now: () => new Date("2026-09-04T10:00:00Z") });
  const groceries = books.createExpenseCategory(ada, { name: "Groceries", defaultLimit: 400 });
  const transit = books.createExpenseCategory(ada, { name: "Transit", defaultLimit: 50 });
  books.addExpense(ada, {
    categoryId: groceries.id,
    amount: 450,
    date: "2026-09-04",
    description: "market",
  });
  books.addExpense(ada, {
    categoryId: transit.id,
    amount: 50,
    date: "2026-09-04",
    description: "pass",
  });

  expect(books.snapshot(ada).limits).toEqual([
    { categoryId: groceries.id, limit: 400, spent: 450, overspend: true },
    { categoryId: transit.id, limit: 50, spent: 50, overspend: false },
  ]);
});

Deno.test("this Month lists only Expenses whose date falls in the User's calendar month", () => {
  const books = createBooksDriver({ now: () => new Date("2026-08-31T22:30:00Z") });
  const berlin = { id: "berlin", email: "berlin@example.com", timezone: "Europe/Berlin" };
  const groceries = books.createExpenseCategory(berlin, { name: "Groceries" });
  books.addExpense(berlin, {
    categoryId: groceries.id,
    amount: 8,
    date: "2026-08-31",
    description: "august",
  });
  const september = books.addExpense(berlin, {
    categoryId: groceries.id,
    amount: 9,
    date: "2026-09-01",
    description: "september",
  });

  expect(books.snapshot(berlin).month).toEqual({ year: 2026, month: 9 });
  expect(books.snapshot(berlin).expenses).toEqual([
    {
      id: september.id,
      categoryId: groceries.id,
      amount: 9,
      date: "2026-09-01",
      description: "september",
    },
  ]);
});

Deno.test("the User can edit an Expense Category", () => {
  const books = createBooksDriver({ now: () => new Date("2026-09-04T10:00:00Z") });
  const groceries = books.createExpenseCategory(ada, { name: "Groceries" });

  expect(books.editExpenseCategory(ada, groceries.id, { name: "Food" }).name).toBe("Food");
  expect(books.snapshot(ada).categories).toEqual([
    { id: groceries.id, name: "Food", defaultLimit: 0, archived: false },
  ]);
});

Deno.test("the User can edit an Expense", () => {
  const books = createBooksDriver({ now: () => new Date("2026-09-04T10:00:00Z") });
  const groceries = books.createExpenseCategory(ada, { name: "Groceries" });
  const transit = books.createExpenseCategory(ada, { name: "Transit" });
  const expense = books.addExpense(ada, {
    categoryId: groceries.id,
    amount: 12.5,
    date: "2026-09-04",
    description: "market",
  });

  const edited = books.editExpense(ada, expense.id, {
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
  expect(books.snapshot(ada).expenses).toEqual([edited]);
  expect(books.snapshot(ada).remainder).toBe(-3.2);
  expect(books.snapshot(ada).limits).toEqual([
    { categoryId: groceries.id, limit: 0, spent: 0, overspend: false },
    { categoryId: transit.id, limit: 0, spent: 3.2, overspend: true },
  ]);
});

Deno.test("the User can delete an Expense", () => {
  const books = createBooksDriver({ now: () => new Date("2026-09-04T10:00:00Z") });
  const groceries = books.createExpenseCategory(ada, { name: "Groceries" });
  const expense = books.addExpense(ada, {
    categoryId: groceries.id,
    amount: 12.5,
    date: "2026-09-04",
    description: "market",
  });

  books.deleteExpense(ada, expense.id);
  expect(books.snapshot(ada).expenses).toEqual([]);
  expect(() => books.deleteExpense(ada, expense.id)).toThrow(UnknownExpenseError);
});

Deno.test("a blank Category name is refused", () => {
  const books = createBooksDriver({ now: () => new Date("2026-09-04T10:00:00Z") });
  const groceries = books.createExpenseCategory(ada, { name: "Groceries" });

  expect(() => books.createExpenseCategory(ada, { name: "  " })).toThrow(InvalidNameError);
  expect(() => books.editExpenseCategory(ada, groceries.id, { name: "" })).toThrow(
    InvalidNameError,
  );
  expect(books.snapshot(ada).categories.map((category) => category.name)).toEqual(["Groceries"]);
});

Deno.test("a duplicate Category name is refused", () => {
  const books = createBooksDriver({ now: () => new Date("2026-09-04T10:00:00Z") });
  books.createExpenseCategory(ada, { name: "Groceries" });

  expect(() => books.createExpenseCategory(ada, { name: "Groceries" })).toThrow(
    DuplicateCategoryError,
  );
  expect(books.snapshot(ada).categories).toHaveLength(1);
});

Deno.test("a negative Limit is refused", () => {
  const books = createBooksDriver({ now: () => new Date("2026-09-04T10:00:00Z") });
  expect(() =>
    books.createExpenseCategory(ada, { name: "Groceries", defaultLimit: -1 }),
  ).toThrow(InvalidLimitError);

  const groceries = books.createExpenseCategory(ada, { name: "Groceries", defaultLimit: 400 });
  expect(() =>
    books.editExpenseCategory(ada, groceries.id, { name: "Groceries", defaultLimit: -1 }),
  ).toThrow(InvalidLimitError);
  expect(() => books.setMonthLimit(ada, groceries.id, -1)).toThrow(InvalidLimitError);
  expect(books.snapshot(ada).categories[0]?.defaultLimit).toBe(400);
  expect(books.snapshot(ada).limits[0]?.limit).toBe(400);
});

Deno.test("imported books keep prior Months in Opening", () => {
  const source = createBooksDriver({ now: () => new Date("2026-05-10T10:00:00Z") });
  const groceries = source.createExpenseCategory(ada, { name: "Groceries", defaultLimit: 400 });
  source.setOpening(ada, 1000);
  source.addExpense(ada, {
    categoryId: groceries.id,
    amount: 200,
    date: "2026-05-10",
    description: "lidl",
  });
  const books = source.exportBooks(ada);

  const dest = createBooksDriver({ now: () => new Date("2026-09-04T10:00:00Z") });
  dest.importBooks(ada, books);
  expect(dest.snapshot(ada)).toMatchObject({
    opening: 800,
    remainder: 0,
    closing: 800,
    expenses: [],
    categories: [{ id: groceries.id, name: "Groceries", defaultLimit: 400, archived: false }],
  });
  expect(dest.snapshot(ada, { year: 2026, month: 5 }).expenses).toEqual([
    expect.objectContaining({ categoryId: groceries.id, amount: 200, description: "lidl" }),
  ]);
});

Deno.test("the User can put their Expense Categories in their own order", () => {
  const books = createBooksDriver({ now: () => new Date("2026-09-04T10:00:00Z") });
  const groceries = books.createExpenseCategory(ada, { name: "Groceries" });
  const rent = books.createExpenseCategory(ada, { name: "Rent" });
  const travel = books.createExpenseCategory(ada, { name: "Travel" });

  books.reorderCategories(ada, "expense", [rent.id, travel.id, groceries.id]);

  expect(books.snapshot(ada).categories.map((category) => category.name)).toEqual([
    "Rent",
    "Travel",
    "Groceries",
  ]);
});

Deno.test("reordering leaves unlisted Categories after the ones the User named", () => {
  const books = createBooksDriver({ now: () => new Date("2026-09-04T10:00:00Z") });
  const groceries = books.createExpenseCategory(ada, { name: "Groceries" });
  const rent = books.createExpenseCategory(ada, { name: "Rent" });
  books.createExpenseCategory(ada, { name: "Travel" });

  books.reorderCategories(ada, "expense", [rent.id, groceries.id]);

  expect(books.snapshot(ada).categories.map((category) => category.name)).toEqual([
    "Rent",
    "Groceries",
    "Travel",
  ]);
});

Deno.test("reordering an unknown Category is refused and leaves the order alone", () => {
  const books = createBooksDriver({ now: () => new Date("2026-09-04T10:00:00Z") });
  const groceries = books.createExpenseCategory(ada, { name: "Groceries" });
  const rent = books.createExpenseCategory(ada, { name: "Rent" });

  expect(() => books.reorderCategories(ada, "expense", [rent.id, "nope"])).toThrow(
    UnknownCategoryError,
  );
  expect(() => books.reorderCategories(ada, "investment", [rent.id])).toThrow(
    UnknownInvestmentCategoryError,
  );
  expect(books.snapshot(ada).categories.map((category) => category.id)).toEqual([
    groceries.id,
    rent.id,
  ]);
});

Deno.test("the User can put their Investment Categories in their own order", () => {
  const books = createBooksDriver({ now: () => new Date("2026-09-04T10:00:00Z") });
  const etfs = books.createInvestmentCategory(ada, { name: "ETFs" });
  const crypto = books.createInvestmentCategory(ada, { name: "Crypto" });

  books.reorderCategories(ada, "investment", [crypto.id, etfs.id]);

  expect(books.snapshot(ada).investmentCategories.map((category) => category.name)).toEqual([
    "Crypto",
    "ETFs",
  ]);
});

Deno.test("an order the User chose survives export and import", () => {
  const source = createBooksDriver({ now: () => new Date("2026-09-04T10:00:00Z") });
  const groceries = source.createExpenseCategory(ada, { name: "Groceries" });
  const rent = source.createExpenseCategory(ada, { name: "Rent" });
  source.reorderCategories(ada, "expense", [rent.id, groceries.id]);

  const dest = createBooksDriver({ now: () => new Date("2026-09-04T10:00:00Z") });
  dest.importBooks(ada, source.exportBooks(ada));

  expect(dest.snapshot(ada).categories.map((category) => category.name)).toEqual([
    "Rent",
    "Groceries",
  ]);
});

Deno.test("turning an Expense Category into an Investment Category brings its Transactions along", () => {
  const books = createBooksDriver({ now: () => new Date("2026-09-04T10:00:00Z") });
  const crypto = books.createExpenseCategory(ada, { name: "Crypto", defaultLimit: 400 });
  books.addExpense(ada, {
    categoryId: crypto.id,
    amount: 250,
    date: "2026-09-04",
    description: "btc",
  });

  books.changeCategoryKind(ada, crypto.id, "investment");

  const snapshot = books.snapshot(ada);
  expect(snapshot.categories).toEqual([]);
  expect(snapshot.investmentCategories).toEqual([
    { id: crypto.id, name: "Crypto", defaultTarget: 400, archived: false },
  ]);
  expect(snapshot.expenses).toEqual([]);
  expect(snapshot.investments).toEqual([
    expect.objectContaining({ categoryId: crypto.id, amount: 250, description: "btc" }),
  ]);
  expect(snapshot.limits).toEqual([]);
  expect(snapshot.targets).toEqual([
    { categoryId: crypto.id, target: 400, invested: 250, success: false },
  ]);
});

Deno.test("changing a Category's kind leaves Remainder and Closing where they were", () => {
  const books = createBooksDriver({ now: () => new Date("2026-09-04T10:00:00Z") });
  const crypto = books.createExpenseCategory(ada, { name: "Crypto" });
  books.setOpening(ada, 1000);
  books.addExpense(ada, {
    categoryId: crypto.id,
    amount: 250,
    date: "2026-09-04",
    description: "btc",
  });
  const before = books.snapshot(ada);

  books.changeCategoryKind(ada, crypto.id, "investment");

  const after = books.snapshot(ada);
  expect(after.remainder).toBe(before.remainder);
  expect(after.closing).toBe(before.closing);
});

Deno.test("a Month's own Limit becomes that Month's Target when the kind changes", () => {
  const books = createBooksDriver({ now: () => new Date("2026-09-04T10:00:00Z") });
  const crypto = books.createExpenseCategory(ada, { name: "Crypto", defaultLimit: 400 });
  books.setMonthLimit(ada, crypto.id, 900);

  books.changeCategoryKind(ada, crypto.id, "investment");

  expect(books.snapshot(ada).targets).toEqual([
    { categoryId: crypto.id, target: 900, invested: 0, success: false },
  ]);
});

Deno.test("turning an Investment Category into an Expense Category brings its Transactions along", () => {
  const books = createBooksDriver({ now: () => new Date("2026-09-04T10:00:00Z") });
  const gadgets = books.createInvestmentCategory(ada, { name: "Gadgets", defaultTarget: 300 });
  books.addInvestment(ada, {
    categoryId: gadgets.id,
    amount: 450,
    date: "2026-09-04",
    description: "laptop",
  });

  books.changeCategoryKind(ada, gadgets.id, "expense");

  const snapshot = books.snapshot(ada);
  expect(snapshot.investmentCategories).toEqual([]);
  expect(snapshot.categories).toEqual([
    { id: gadgets.id, name: "Gadgets", defaultLimit: 300, archived: false },
  ]);
  expect(snapshot.investments).toEqual([]);
  expect(snapshot.expenses).toEqual([
    expect.objectContaining({ categoryId: gadgets.id, amount: 450, description: "laptop" }),
  ]);
  expect(snapshot.limits).toEqual([
    { categoryId: gadgets.id, limit: 300, spent: 450, overspend: true },
  ]);
});

Deno.test("a kind change that would duplicate a name on the other side is refused", () => {
  const books = createBooksDriver({ now: () => new Date("2026-09-04T10:00:00Z") });
  const expenseTravel = books.createExpenseCategory(ada, { name: "Travel" });
  books.createInvestmentCategory(ada, { name: "travel" });

  expect(() => books.changeCategoryKind(ada, expenseTravel.id, "investment")).toThrow(
    DuplicateInvestmentCategoryError,
  );
  expect(books.snapshot(ada).categories).toEqual([
    { id: expenseTravel.id, name: "Travel", defaultLimit: 0, archived: false },
  ]);
});

Deno.test("changing an unknown Category's kind is refused", () => {
  const books = createBooksDriver({ now: () => new Date("2026-09-04T10:00:00Z") });
  expect(() => books.changeCategoryKind(ada, "nope", "investment")).toThrow(UnknownCategoryError);
  expect(() => books.changeCategoryKind(ada, "nope", "expense")).toThrow(
    UnknownInvestmentCategoryError,
  );
});

Deno.test("changing a Category to the kind it already has does nothing", () => {
  const books = createBooksDriver({ now: () => new Date("2026-09-04T10:00:00Z") });
  const groceries = books.createExpenseCategory(ada, { name: "Groceries", defaultLimit: 400 });

  books.changeCategoryKind(ada, groceries.id, "expense");

  expect(books.snapshot(ada).categories).toEqual([
    { id: groceries.id, name: "Groceries", defaultLimit: 400, archived: false },
  ]);
  expect(books.snapshot(ada).investmentCategories).toEqual([]);
});

Deno.test("an archived Category leaves the Month list and waits under archived", () => {
  const books = createBooksDriver({ now: () => new Date("2026-09-04T10:00:00Z") });
  const gym = books.createExpenseCategory(ada, { name: "Gym", defaultLimit: 50 });
  books.createExpenseCategory(ada, { name: "Groceries", defaultLimit: 400 });

  books.setCategoryArchived(ada, gym.id, true);

  const snapshot = books.snapshot(ada);
  expect(snapshot.categories.map((category) => category.name)).toEqual(["Groceries"]);
  expect(snapshot.archivedCategories).toEqual([
    { id: gym.id, name: "Gym", defaultLimit: 50, archived: true },
  ]);
  expect(snapshot.limits.map((limit) => limit.categoryId)).not.toContain(gym.id);
});

Deno.test("a Month that still holds the archived Category's Expenses keeps showing it", () => {
  const books = createBooksDriver({ now: () => new Date("2026-10-04T10:00:00Z") });
  const gym = books.createExpenseCategory(ada, { name: "Gym", defaultLimit: 50 });
  books.addExpense(ada, {
    categoryId: gym.id,
    amount: 30,
    date: "2026-09-12",
    description: "day pass",
  });

  books.setCategoryArchived(ada, gym.id, true);

  expect(books.snapshot(ada).categories).toEqual([]);
  const september = books.snapshot(ada, { year: 2026, month: 9 });
  expect(september.categories).toEqual([
    { id: gym.id, name: "Gym", defaultLimit: 50, archived: true },
  ]);
  expect(september.limits).toEqual([
    { categoryId: gym.id, limit: 50, spent: 30, overspend: false },
  ]);
});

Deno.test("archiving a Category leaves Remainder and Closing where they were", () => {
  const books = createBooksDriver({ now: () => new Date("2026-09-04T10:00:00Z") });
  const gym = books.createExpenseCategory(ada, { name: "Gym" });
  books.setOpening(ada, 1000);
  books.addExpense(ada, {
    categoryId: gym.id,
    amount: 30,
    date: "2026-09-12",
    description: "day pass",
  });
  const before = books.snapshot(ada);

  books.setCategoryArchived(ada, gym.id, true);

  const after = books.snapshot(ada);
  expect(after.remainder).toBe(before.remainder);
  expect(after.closing).toBe(before.closing);
  expect(after.expenses).toEqual(before.expenses);
});

Deno.test("unarchiving puts a Category back where it was in the list", () => {
  const books = createBooksDriver({ now: () => new Date("2026-09-04T10:00:00Z") });
  const gym = books.createExpenseCategory(ada, { name: "Gym" });
  books.createExpenseCategory(ada, { name: "Groceries" });

  books.setCategoryArchived(ada, gym.id, true);
  books.setCategoryArchived(ada, gym.id, false);

  expect(books.snapshot(ada).categories.map((category) => category.name)).toEqual([
    "Gym",
    "Groceries",
  ]);
  expect(books.snapshot(ada).archivedCategories).toEqual([]);
});

Deno.test("an archived Investment Category leaves the Month list the same way", () => {
  const books = createBooksDriver({ now: () => new Date("2026-10-04T10:00:00Z") });
  const coins = books.createInvestmentCategory(ada, { name: "Coins", defaultTarget: 100 });
  books.addInvestment(ada, {
    categoryId: coins.id,
    amount: 40,
    date: "2026-09-12",
    description: "buy",
  });

  books.setCategoryArchived(ada, coins.id, true);

  expect(books.snapshot(ada).investmentCategories).toEqual([]);
  expect(books.snapshot(ada).archivedInvestmentCategories).toEqual([
    { id: coins.id, name: "Coins", defaultTarget: 100, archived: true },
  ]);
  expect(books.snapshot(ada, { year: 2026, month: 9 }).investmentCategories).toEqual([
    { id: coins.id, name: "Coins", defaultTarget: 100, archived: true },
  ]);
});

Deno.test("archiving an unknown Category is refused", () => {
  const books = createBooksDriver({ now: () => new Date("2026-09-04T10:00:00Z") });
  expect(() => books.setCategoryArchived(ada, "nope", true)).toThrow(UnknownCategoryError);
});

Deno.test("an archived Category keeps its name reserved and survives a kind change", () => {
  const books = createBooksDriver({ now: () => new Date("2026-09-04T10:00:00Z") });
  const gym = books.createExpenseCategory(ada, { name: "Gym" });
  books.setCategoryArchived(ada, gym.id, true);

  expect(() => books.createExpenseCategory(ada, { name: "gym" })).toThrow(DuplicateCategoryError);

  books.changeCategoryKind(ada, gym.id, "investment");
  expect(books.snapshot(ada).archivedInvestmentCategories).toEqual([
    { id: gym.id, name: "Gym", defaultTarget: 0, archived: true },
  ]);
});

Deno.test("an archived Category survives export and import", () => {
  const source = createBooksDriver({ now: () => new Date("2026-09-04T10:00:00Z") });
  const gym = source.createExpenseCategory(ada, { name: "Gym" });
  source.createExpenseCategory(ada, { name: "Groceries" });
  source.setCategoryArchived(ada, gym.id, true);

  const dest = createBooksDriver({ now: () => new Date("2026-09-04T10:00:00Z") });
  dest.importBooks(ada, source.exportBooks(ada));

  expect(dest.snapshot(ada).categories.map((category) => category.name)).toEqual(["Groceries"]);
  expect(dest.snapshot(ada).archivedCategories.map((category) => category.name)).toEqual(["Gym"]);
});

Deno.test("reordering live Categories leaves an archived one where it was", () => {
  const books = createBooksDriver({ now: () => new Date("2026-09-04T10:00:00Z") });
  const gym = books.createExpenseCategory(ada, { name: "Gym" });
  const groceries = books.createExpenseCategory(ada, { name: "Groceries" });
  const rent = books.createExpenseCategory(ada, { name: "Rent" });
  books.setCategoryArchived(ada, gym.id, true);

  books.reorderCategories(ada, "expense", [rent.id, groceries.id]);

  books.setCategoryArchived(ada, gym.id, false);
  expect(books.snapshot(ada).categories.map((category) => category.name)).toEqual([
    "Gym",
    "Rent",
    "Groceries",
  ]);
});

Deno.test("books imported without archived are live", () => {
  const dest = createBooksDriver({ now: () => new Date("2026-09-04T10:00:00Z") });
  dest.importBooks(
    ada,
    JSON.parse(
      JSON.stringify({
        categories: [{ id: "1", name: "Gym", defaultLimit: 0 }],
        investmentCategories: [],
        expenses: [],
        investments: [],
        incomes: [],
        recurrent: [],
        limits: [],
        targets: [],
        disabledFeatures: [],
      }),
    ),
  );

  expect(dest.snapshot(ada).categories).toEqual([
    { id: "1", name: "Gym", defaultLimit: 0, archived: false },
  ]);
  expect(dest.snapshot(ada).archivedCategories).toEqual([]);
});

Deno.test("domain has no HTTP, UI, or database I/O", async () => {
  const denoConfig = JSON.parse(await Deno.readTextFile(join(packageRoot, "deno.json"))) as {
    imports?: Record<string, string>;
  };
  expect(denoConfig.imports ?? {}).toEqual({});

  const httpUiOrDatabaseImport =
    /\bfrom\s+["'](?:node:(?:fs|http|https|net)|pg|postgres|react|react-dom|hono)["']/;
  for (const file of await sourceFiles(join(packageRoot, "src"))) {
    const source = await Deno.readTextFile(file);
    if (httpUiOrDatabaseImport.test(source)) {
      throw new Error(`${file} imports HTTP, UI, or database I/O`);
    }
  }
});

async function sourceFiles(dir: string): Promise<string[]> {
  const files: string[] = [];
  for await (const entry of Deno.readDir(dir)) {
    const path = join(dir, entry.name);
    if (entry.isDirectory) {
      files.push(...(await sourceFiles(path)));
    } else if (entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts")) {
      files.push(path);
    }
  }
  return files;
}
