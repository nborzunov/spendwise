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
  createLedger,
} from "./index.ts";

const ada = { id: "ada", email: "ada@example.com", timezone: "UTC" };

const packageRoot = join(import.meta.dirname!, "..");

Deno.test("domain loads without HTTP, UI, or database I/O", async () => {
  const domain = await import("./index.ts");
  expect(typeof domain).toBe("object");
});

Deno.test("Opening 2000 and Remainder 500 leave Closing 2500 in this Month", () => {
  const ledger = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  const groceries = ledger.createExpenseCategory(ada, { name: "Groceries" });
  const etfs = ledger.createInvestmentCategory(ada, { name: "ETFs" });
  ledger.setOpening(ada, 2000);
  ledger.addIncome(ada, {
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
  ledger.addInvestment(ada, {
    categoryId: etfs.id,
    amount: 500,
    date: "2026-09-04",
    description: "index",
  });

  const snapshot = ledger.snapshot(ada);
  expect(snapshot.opening).toBe(2000);
  expect(snapshot.remainder).toBe(500);
  expect(snapshot.closing).toBe(2500);
});

Deno.test("skipping the first Opening leaves Cash at 0", () => {
  const ledger = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });

  expect(ledger.snapshot(ada)).toMatchObject({ opening: 0, remainder: 0, closing: 0 });
});

Deno.test("the next Month's Opening is this Month's Closing", () => {
  let now = new Date("2026-09-04T10:00:00Z");
  const ledger = createLedger({ now: () => now });
  ledger.setOpening(ada, 2000);
  ledger.addIncome(ada, {
    amount: 500,
    date: "2026-09-04",
    description: "salary",
  });
  expect(ledger.snapshot(ada)).toMatchObject({ opening: 2000, remainder: 500, closing: 2500 });

  now = new Date("2026-10-04T10:00:00Z");
  expect(ledger.snapshot(ada)).toMatchObject({ opening: 2500, remainder: 0, closing: 2500 });
});

Deno.test("snapshot of a named Month shows that Month's Transactions, not the current Month's", () => {
  const ledger = createLedger({ now: () => new Date("2026-10-04T10:00:00Z") });
  const groceries = ledger.createExpenseCategory(ada, { name: "Groceries" });
  ledger.addExpense(ada, {
    categoryId: groceries.id,
    amount: 40,
    date: "2026-09-04",
    description: "market",
  });
  ledger.addExpense(ada, {
    categoryId: groceries.id,
    amount: 12,
    date: "2026-10-04",
    description: "bread",
  });

  expect(ledger.snapshot(ada).expenses.map((expense) => expense.description)).toEqual(["bread"]);
  expect(
    ledger.snapshot(ada, { year: 2026, month: 9 }).expenses.map((expense) => expense.description),
  ).toEqual(["market"]);
  expect(ledger.snapshot(ada, { year: 2026, month: 9 }).month).toEqual({ year: 2026, month: 9 });
  expect(ledger.snapshot(ada, { year: 2026, month: 9 }).opening).toBe(0);
  expect(ledger.snapshot(ada).opening).toBe(-40);
});

Deno.test("editing a Transaction in a past Month updates later Openings", () => {
  let now = new Date("2026-09-04T10:00:00Z");
  const ledger = createLedger({ now: () => now });
  ledger.setOpening(ada, 2000);
  const income = ledger.addIncome(ada, {
    amount: 500,
    date: "2026-09-04",
    description: "salary",
  });

  now = new Date("2026-10-04T10:00:00Z");
  expect(ledger.snapshot(ada).opening).toBe(2500);

  ledger.editIncome(ada, income.id, {
    amount: 100,
    date: "2026-09-04",
    description: "salary",
  });
  expect(ledger.snapshot(ada).opening).toBe(2100);
});

Deno.test("deleting a Transaction in a past Month updates later Openings", () => {
  let now = new Date("2026-09-04T10:00:00Z");
  const ledger = createLedger({ now: () => now });
  ledger.setOpening(ada, 2000);
  const income = ledger.addIncome(ada, {
    amount: 500,
    date: "2026-09-04",
    description: "salary",
  });

  now = new Date("2026-10-04T10:00:00Z");
  ledger.deleteIncome(ada, income.id);
  expect(ledger.snapshot(ada).opening).toBe(2000);
});

Deno.test("the first Opening can be set only in a Month with no earlier Transactions", () => {
  let now = new Date("2026-09-04T10:00:00Z");
  const ledger = createLedger({ now: () => now });
  expect(ledger.snapshot(ada).canSetOpening).toBe(true);
  ledger.setOpening(ada, 2000);
  ledger.addIncome(ada, {
    amount: 500,
    date: "2026-09-04",
    description: "salary",
  });
  expect(ledger.snapshot(ada).canSetOpening).toBe(true);

  now = new Date("2026-10-04T10:00:00Z");
  expect(ledger.snapshot(ada).canSetOpening).toBe(false);
});

Deno.test("a negative Opening is refused", () => {
  const ledger = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  expect(() => ledger.setOpening(ada, -1)).toThrow(InvalidOpeningError);
  expect(ledger.snapshot(ada).opening).toBe(0);
});

Deno.test("Features are on by default: Limits, Income, Investments, Cash, and Recurrent Income", () => {
  const ledger = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  expect(ledger.snapshot(ada).features).toEqual([
    { id: "limits", name: "Limits", enabled: true },
    { id: "income", name: "Income", enabled: true },
    { id: "investments", name: "Investments", enabled: true },
    { id: "cash", name: "Cash", enabled: true },
    { id: "recurrentIncome", name: "Recurrent Income", enabled: true },
  ]);
});

Deno.test("turning Limits off means overspend does not apply until the Feature is on again", () => {
  const ledger = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  const groceries = ledger.createExpenseCategory(ada, { name: "Groceries", defaultLimit: 400 });
  ledger.addExpense(ada, {
    categoryId: groceries.id,
    amount: 450,
    date: "2026-09-04",
    description: "market",
  });
  expect(ledger.snapshot(ada).limits).toEqual([
    { categoryId: groceries.id, limit: 400, spent: 450, overspend: true },
  ]);

  ledger.setFeature(ada, "limits", false);
  expect(ledger.snapshot(ada).features).toEqual([
    { id: "limits", name: "Limits", enabled: false },
    { id: "income", name: "Income", enabled: true },
    { id: "investments", name: "Investments", enabled: true },
    { id: "cash", name: "Cash", enabled: true },
    { id: "recurrentIncome", name: "Recurrent Income", enabled: true },
  ]);
  expect(ledger.snapshot(ada).limits).toEqual([]);
  expect(ledger.snapshot(ada).expenses).toHaveLength(1);

  ledger.setFeature(ada, "limits", true);
  expect(ledger.snapshot(ada).limits).toEqual([
    { categoryId: groceries.id, limit: 400, spent: 450, overspend: true },
  ]);
});

Deno.test("turning Income off means Income and Remainder do not apply until the Feature is on again", () => {
  const ledger = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  const groceries = ledger.createExpenseCategory(ada, { name: "Groceries" });
  ledger.addIncome(ada, {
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
  expect(ledger.snapshot(ada)).toMatchObject({ remainder: 1000, closing: 1000 });
  expect(ledger.snapshot(ada).incomes).toHaveLength(1);

  ledger.setFeature(ada, "income", false);
  expect(ledger.snapshot(ada).incomes).toEqual([]);
  expect(ledger.snapshot(ada).expenses).toHaveLength(1);
  expect(ledger.snapshot(ada)).toMatchObject({ remainder: -2000, closing: -2000 });

  ledger.setFeature(ada, "income", true);
  expect(ledger.snapshot(ada).incomes).toHaveLength(1);
  expect(ledger.snapshot(ada)).toMatchObject({ remainder: 1000, closing: 1000 });
});

Deno.test("turning Investments off means they do not change Remainder until the Feature is on again", () => {
  const ledger = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  const groceries = ledger.createExpenseCategory(ada, { name: "Groceries" });
  const etfs = ledger.createInvestmentCategory(ada, { name: "ETFs", defaultTarget: 500 });
  ledger.addIncome(ada, {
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
  ledger.addInvestment(ada, {
    categoryId: etfs.id,
    amount: 500,
    date: "2026-09-04",
    description: "index",
  });
  expect(ledger.snapshot(ada).remainder).toBe(500);
  expect(ledger.snapshot(ada).targets).toEqual([
    { categoryId: etfs.id, target: 500, invested: 500, success: true },
  ]);

  ledger.setFeature(ada, "investments", false);
  expect(ledger.snapshot(ada).investments).toEqual([]);
  expect(ledger.snapshot(ada).investmentCategories).toEqual([]);
  expect(ledger.snapshot(ada).targets).toEqual([]);
  expect(ledger.snapshot(ada).remainder).toBe(1000);

  ledger.setFeature(ada, "investments", true);
  expect(ledger.snapshot(ada).remainder).toBe(500);
  expect(ledger.snapshot(ada).investments).toHaveLength(1);
  expect(ledger.snapshot(ada).targets).toEqual([
    { categoryId: etfs.id, target: 500, invested: 500, success: true },
  ]);
});

Deno.test("turning Cash off means Opening and Closing do not apply until the Feature is on again", () => {
  const ledger = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  ledger.setOpening(ada, 2000);
  ledger.addIncome(ada, {
    amount: 500,
    date: "2026-09-04",
    description: "salary",
  });
  expect(ledger.snapshot(ada)).toMatchObject({
    opening: 2000,
    remainder: 500,
    closing: 2500,
    canSetOpening: true,
  });

  ledger.setFeature(ada, "cash", false);
  expect(ledger.snapshot(ada).features).toEqual([
    { id: "limits", name: "Limits", enabled: true },
    { id: "income", name: "Income", enabled: true },
    { id: "investments", name: "Investments", enabled: true },
    { id: "cash", name: "Cash", enabled: false },
    { id: "recurrentIncome", name: "Recurrent Income", enabled: true },
  ]);
  expect(ledger.snapshot(ada).canSetOpening).toBe(false);

  ledger.setFeature(ada, "cash", true);
  expect(ledger.snapshot(ada)).toMatchObject({
    opening: 2000,
    remainder: 500,
    closing: 2500,
    canSetOpening: true,
  });
});

Deno.test("Expense Categories, Expenses, Month, and Auth are not Features and cannot be turned off", () => {
  const ledger = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  const groceries = ledger.createExpenseCategory(ada, { name: "Groceries" });
  ledger.addExpense(ada, {
    categoryId: groceries.id,
    amount: 12,
    date: "2026-09-04",
    description: "market",
  });

  expect(ledger.snapshot(ada).features.map((feature) => feature.id)).toEqual([
    "limits",
    "income",
    "investments",
    "cash",
    "recurrentIncome",
  ]);
  expect(() => ledger.setFeature(ada, "auth", false)).toThrow(UnknownFeatureError);
  expect(() => ledger.setFeature(ada, "expenses", false)).toThrow(UnknownFeatureError);
  expect(() => ledger.setFeature(ada, "expenseCategories", false)).toThrow(UnknownFeatureError);
  expect(() => ledger.setFeature(ada, "month", false)).toThrow(UnknownFeatureError);
  expect(ledger.snapshot(ada).categories).toHaveLength(1);
  expect(ledger.snapshot(ada).expenses).toHaveLength(1);
  expect(ledger.snapshot(ada).month).toEqual({ year: 2026, month: 9 });
});

Deno.test("Income 3000, Expenses 2000, and Investments 500 leave Remainder 500 in this Month", () => {
  const ledger = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  const groceries = ledger.createExpenseCategory(ada, { name: "Groceries" });
  const etfs = ledger.createInvestmentCategory(ada, { name: "ETFs" });
  ledger.addIncome(ada, {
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
  const investment = ledger.addInvestment(ada, {
    categoryId: etfs.id,
    amount: 500,
    date: "2026-09-04",
    description: "index",
  });

  const snapshot = ledger.snapshot(ada);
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
  const ledger = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  const etfs = ledger.createInvestmentCategory(ada, { name: "ETFs", defaultTarget: 500 });

  expect(etfs).toEqual({ id: etfs.id, name: "ETFs", defaultTarget: 500, archived: false });
  expect(
    ledger.editInvestmentCategory(ada, etfs.id, { name: "Index funds", defaultTarget: 600 }),
  ).toEqual({
    id: etfs.id,
    name: "Index funds",
    defaultTarget: 600,
    archived: false,
  });
  expect(ledger.snapshot(ada).investmentCategories).toEqual([
    { id: etfs.id, name: "Index funds", defaultTarget: 600, archived: false },
  ]);
});

Deno.test("the first time a Month is used, it copies each Investment Category's default Target", () => {
  const ledger = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  const etfs = ledger.createInvestmentCategory(ada, { name: "ETFs", defaultTarget: 500 });

  expect(ledger.snapshot(ada).targets).toEqual([
    { categoryId: etfs.id, target: 500, invested: 0, success: false },
  ]);
});

Deno.test("changing an Investment Category's default Target does not rewrite a Month that already copied it", () => {
  let now = new Date("2026-06-15T10:00:00Z");
  const ledger = createLedger({ now: () => now });
  const etfs = ledger.createInvestmentCategory(ada, { name: "ETFs", defaultTarget: 500 });
  expect(ledger.snapshot(ada).targets).toEqual([
    { categoryId: etfs.id, target: 500, invested: 0, success: false },
  ]);

  ledger.editInvestmentCategory(ada, etfs.id, { name: "ETFs", defaultTarget: 700 });
  expect(ledger.snapshot(ada).investmentCategories[0]?.defaultTarget).toBe(700);
  expect(ledger.snapshot(ada).targets).toEqual([
    { categoryId: etfs.id, target: 500, invested: 0, success: false },
  ]);

  now = new Date("2026-09-04T10:00:00Z");
  expect(ledger.snapshot(ada).targets).toEqual([
    { categoryId: etfs.id, target: 700, invested: 0, success: false },
  ]);

  now = new Date("2026-06-15T10:00:00Z");
  expect(ledger.snapshot(ada).targets).toEqual([
    { categoryId: etfs.id, target: 500, invested: 0, success: false },
  ]);
});

Deno.test("meeting or exceeding a Target is success, not overspend", () => {
  const ledger = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  const etfs = ledger.createInvestmentCategory(ada, { name: "ETFs", defaultTarget: 500 });

  ledger.addInvestment(ada, {
    categoryId: etfs.id,
    amount: 500,
    date: "2026-09-04",
    description: "index",
  });
  expect(ledger.snapshot(ada).targets).toEqual([
    { categoryId: etfs.id, target: 500, invested: 500, success: true },
  ]);
  expect(ledger.snapshot(ada).targets[0]).not.toHaveProperty("overspend");

  ledger.addInvestment(ada, {
    categoryId: etfs.id,
    amount: 100,
    date: "2026-09-05",
    description: "more",
  });
  expect(ledger.snapshot(ada).targets).toEqual([
    { categoryId: etfs.id, target: 500, invested: 600, success: true },
  ]);
});

Deno.test("a Target of zero, or nothing invested, is neither success nor failure", () => {
  const ledger = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  const etfs = ledger.createInvestmentCategory(ada, { name: "ETFs", defaultTarget: 500 });
  const crypto = ledger.createInvestmentCategory(ada, { name: "Crypto", defaultTarget: 0 });

  expect(ledger.snapshot(ada).targets).toEqual([
    { categoryId: etfs.id, target: 500, invested: 0, success: false },
    { categoryId: crypto.id, target: 0, invested: 0, success: false },
  ]);
  expect(ledger.snapshot(ada).targets[0]).not.toHaveProperty("overspend");
});

Deno.test("the User can edit an Investment", () => {
  const ledger = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  const etfs = ledger.createInvestmentCategory(ada, { name: "ETFs" });
  const crypto = ledger.createInvestmentCategory(ada, { name: "Crypto" });
  const investment = ledger.addInvestment(ada, {
    categoryId: etfs.id,
    amount: 500,
    date: "2026-09-04",
    description: "index",
  });

  const edited = ledger.editInvestment(ada, investment.id, {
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
  expect(ledger.snapshot(ada).investments).toEqual([edited]);
  expect(ledger.snapshot(ada).remainder).toBe(-200);
});

Deno.test("the User can delete an Investment", () => {
  const ledger = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  const etfs = ledger.createInvestmentCategory(ada, { name: "ETFs" });
  const investment = ledger.addInvestment(ada, {
    categoryId: etfs.id,
    amount: 500,
    date: "2026-09-04",
    description: "index",
  });

  ledger.deleteInvestment(ada, investment.id);
  expect(ledger.snapshot(ada).investments).toEqual([]);
  expect(ledger.snapshot(ada).remainder).toBe(0);
  expect(() => ledger.deleteInvestment(ada, investment.id)).toThrow(UnknownInvestmentError);
});

Deno.test("an Investment must belong to an existing Investment Category on that User's books", () => {
  const ledger = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  const sam = { id: "sam", email: "sam@example.com", timezone: "UTC" };
  const groceries = ledger.createExpenseCategory(ada, { name: "Groceries" });
  const sams = ledger.createInvestmentCategory(sam, { name: "ETFs" });

  expect(() =>
    ledger.addInvestment(ada, {
      categoryId: "missing",
      amount: 4,
      date: "2026-09-04",
      description: "none",
    }),
  ).toThrow(UnknownInvestmentCategoryError);
  expect(() =>
    ledger.addInvestment(ada, {
      categoryId: groceries.id,
      amount: 4,
      date: "2026-09-04",
      description: "none",
    }),
  ).toThrow(UnknownInvestmentCategoryError);
  expect(() =>
    ledger.addInvestment(ada, {
      categoryId: sams.id,
      amount: 4,
      date: "2026-09-04",
      description: "none",
    }),
  ).toThrow(UnknownInvestmentCategoryError);
  expect(ledger.snapshot(ada).investments).toEqual([]);
});

Deno.test("this Month lists only Investments whose date falls in the User's calendar month", () => {
  const ledger = createLedger({ now: () => new Date("2026-08-31T22:30:00Z") });
  const berlin = { id: "berlin", email: "berlin@example.com", timezone: "Europe/Berlin" };
  const etfs = ledger.createInvestmentCategory(berlin, { name: "ETFs" });
  ledger.addInvestment(berlin, {
    categoryId: etfs.id,
    amount: 8,
    date: "2026-08-31",
    description: "august",
  });
  const september = ledger.addInvestment(berlin, {
    categoryId: etfs.id,
    amount: 9,
    date: "2026-09-01",
    description: "september",
  });

  expect(ledger.snapshot(berlin).month).toEqual({ year: 2026, month: 9 });
  expect(ledger.snapshot(berlin).investments).toEqual([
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
  const ledger = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  const etfs = ledger.createInvestmentCategory(ada, { name: "ETFs" });

  expect(() => ledger.createInvestmentCategory(ada, { name: "  " })).toThrow(InvalidNameError);
  expect(() => ledger.editInvestmentCategory(ada, etfs.id, { name: "" })).toThrow(InvalidNameError);
  expect(ledger.snapshot(ada).investmentCategories.map((category) => category.name)).toEqual([
    "ETFs",
  ]);
});

Deno.test("a duplicate Investment Category name is refused", () => {
  const ledger = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  ledger.createInvestmentCategory(ada, { name: "ETFs" });

  expect(() => ledger.createInvestmentCategory(ada, { name: "ETFs" })).toThrow(
    DuplicateInvestmentCategoryError,
  );
  expect(ledger.snapshot(ada).investmentCategories).toHaveLength(1);
});

Deno.test("a non-positive Investment is refused", () => {
  const ledger = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  const etfs = ledger.createInvestmentCategory(ada, { name: "ETFs" });

  expect(() =>
    ledger.addInvestment(ada, {
      categoryId: etfs.id,
      amount: 0,
      date: "2026-09-04",
      description: "zero",
    }),
  ).toThrow(InvalidAmountError);
  expect(() =>
    ledger.addInvestment(ada, {
      categoryId: etfs.id,
      amount: -1,
      date: "2026-09-04",
      description: "negative",
    }),
  ).toThrow(InvalidAmountError);
  expect(ledger.snapshot(ada).investments).toEqual([]);
});

Deno.test("a negative Target is refused", () => {
  const ledger = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  expect(() =>
    ledger.createInvestmentCategory(ada, { name: "ETFs", defaultTarget: -1 }),
  ).toThrow(InvalidTargetError);

  const etfs = ledger.createInvestmentCategory(ada, { name: "ETFs", defaultTarget: 500 });
  expect(() =>
    ledger.editInvestmentCategory(ada, etfs.id, { name: "ETFs", defaultTarget: -1 }),
  ).toThrow(InvalidTargetError);
  expect(ledger.snapshot(ada).investmentCategories[0]?.defaultTarget).toBe(500);
  expect(ledger.snapshot(ada).targets[0]?.target).toBe(500);
});

Deno.test("Income 3000 and Expenses 2000 leave Remainder 1000 in this Month", () => {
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

Deno.test("the User can edit an Income", () => {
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
});

Deno.test("the User can delete an Income", () => {
  const ledger = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  const income = ledger.addIncome(ada, {
    amount: 3000,
    date: "2026-09-04",
    description: "salary",
  });

  ledger.deleteIncome(ada, income.id);
  expect(ledger.snapshot(ada).incomes).toEqual([]);
  expect(ledger.snapshot(ada).remainder).toBe(0);
  expect(() => ledger.deleteIncome(ada, income.id)).toThrow(UnknownIncomeError);
});

Deno.test("this Month lists only Income whose date falls in the User's calendar month", () => {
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

Deno.test("a recurrent Income of 3000 appears in this Month without a one-off capture", () => {
  const ledger = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  ledger.setRecurrentIncome(ada, { amount: 3000, description: "salary" });

  const snapshot = ledger.snapshot(ada);
  expect(snapshot.recurrentIncome).toEqual({ amount: 3000, description: "salary" });
  expect(snapshot.incomes).toEqual([
    { id: expect.any(String), amount: 3000, date: "2026-09-01", description: "salary" },
  ]);
  expect(snapshot.remainder).toBe(3000);
});

Deno.test("the next Month shows the recurrent Income without setting it again", () => {
  let now = new Date("2026-09-04T10:00:00Z");
  const ledger = createLedger({ now: () => now });
  ledger.setRecurrentIncome(ada, { amount: 3000, description: "salary" });

  now = new Date("2026-10-04T10:00:00Z");
  const snapshot = ledger.snapshot(ada);
  expect(snapshot.incomes).toEqual([
    { id: expect.any(String), amount: 3000, date: "2026-10-01", description: "salary" },
  ]);
  expect(snapshot).toMatchObject({ opening: 3000, remainder: 3000, closing: 6000 });
});

Deno.test("stopping a recurrent Income keeps prior Months in Opening", () => {
  let now = new Date("2026-09-04T10:00:00Z");
  const ledger = createLedger({ now: () => now });
  ledger.setRecurrentIncome(ada, { amount: 3000, description: "salary" });

  now = new Date("2026-10-04T10:00:00Z");
  expect(ledger.snapshot(ada)).toMatchObject({ opening: 3000, remainder: 3000, closing: 6000 });

  ledger.clearRecurrentIncome(ada);
  expect(ledger.snapshot(ada).recurrentIncome).toBeNull();
  expect(ledger.snapshot(ada).incomes).toEqual([]);
  expect(ledger.snapshot(ada)).toMatchObject({ opening: 3000, remainder: 0, closing: 3000 });
});

Deno.test("changing a recurrent Income in the same Month replaces the amount", () => {
  const ledger = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  ledger.setRecurrentIncome(ada, { amount: 3000, description: "salary" });

  expect(ledger.setRecurrentIncome(ada, { amount: 3500, description: "pay" })).toEqual({
    amount: 3500,
    description: "pay",
  });
  expect(ledger.snapshot(ada).incomes).toEqual([
    { id: expect.any(String), amount: 3500, date: "2026-09-01", description: "pay" },
  ]);
  expect(ledger.snapshot(ada).remainder).toBe(3500);
});

Deno.test("stopping a recurrent Income removes it from this Month", () => {
  const ledger = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  ledger.setRecurrentIncome(ada, { amount: 3000, description: "salary" });

  ledger.clearRecurrentIncome(ada);
  expect(ledger.snapshot(ada).recurrentIncome).toBeNull();
  expect(ledger.snapshot(ada).incomes).toEqual([]);
  expect(ledger.snapshot(ada).remainder).toBe(0);
});

Deno.test("turning Recurrent Income off means scheduled Income does not apply; one-off Income still works", () => {
  const ledger = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  ledger.setRecurrentIncome(ada, { amount: 3000, description: "salary" });
  const gift = ledger.addIncome(ada, {
    amount: 200,
    date: "2026-09-04",
    description: "gift",
  });
  expect(ledger.snapshot(ada).remainder).toBe(3200);
  expect(ledger.snapshot(ada).incomes).toHaveLength(2);

  ledger.setFeature(ada, "recurrentIncome", false);
  expect(ledger.snapshot(ada).recurrentIncome).toBeNull();
  expect(ledger.snapshot(ada).incomes).toEqual([
    {
      id: gift.id,
      amount: 200,
      date: "2026-09-04",
      description: "gift",
    },
  ]);
  expect(ledger.snapshot(ada).remainder).toBe(200);

  ledger.setFeature(ada, "recurrentIncome", true);
  expect(ledger.snapshot(ada).recurrentIncome).toEqual({ amount: 3000, description: "salary" });
  expect(ledger.snapshot(ada).incomes).toHaveLength(2);
  expect(ledger.snapshot(ada).remainder).toBe(3200);
});

Deno.test("turning Income off does not clear the recurrent Income rule", () => {
  const ledger = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  ledger.setRecurrentIncome(ada, { amount: 3000, description: "salary" });
  ledger.setFeature(ada, "income", false);
  expect(ledger.snapshot(ada).incomes).toEqual([]);
  expect(ledger.snapshot(ada).remainder).toBe(0);
  expect(ledger.snapshot(ada).recurrentIncome).toEqual({ amount: 3000, description: "salary" });

  ledger.setFeature(ada, "income", true);
  expect(ledger.snapshot(ada).remainder).toBe(3000);
  expect(ledger.snapshot(ada).recurrentIncome).toEqual({ amount: 3000, description: "salary" });
});

Deno.test("a non-positive recurrent Income amount is refused", () => {
  const ledger = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  expect(() => ledger.setRecurrentIncome(ada, { amount: 0, description: "zero" })).toThrow(
    InvalidAmountError,
  );
  expect(() => ledger.setRecurrentIncome(ada, { amount: -1, description: "negative" })).toThrow(
    InvalidAmountError,
  );
  expect(ledger.snapshot(ada).recurrentIncome).toBeNull();
  expect(ledger.snapshot(ada).incomes).toEqual([]);
  expect(ledger.snapshot(ada).remainder).toBe(0);
});

Deno.test("a non-positive Income amount is refused", () => {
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

Deno.test("adding an Expense to a Category records it in this Month", () => {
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
  const ledger = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  const groceries = ledger.createExpenseCategory(ada, { name: "Groceries", defaultLimit: 400 });

  expect(groceries).toEqual({
    id: groceries.id,
    name: "Groceries",
    defaultLimit: 400,
    archived: false,
  });
  expect(ledger.editExpenseCategory(ada, groceries.id, { name: "Food", defaultLimit: 500 })).toEqual({
    id: groceries.id,
    name: "Food",
    defaultLimit: 500,
    archived: false,
  });
  expect(ledger.snapshot(ada).categories).toEqual([
    { id: groceries.id, name: "Food", defaultLimit: 500, archived: false },
  ]);
});

Deno.test("the first time a Month is used, it copies each Category's default Limit", () => {
  const ledger = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  const groceries = ledger.createExpenseCategory(ada, { name: "Groceries", defaultLimit: 400 });

  expect(ledger.snapshot(ada).limits).toEqual([
    { categoryId: groceries.id, limit: 400, spent: 0, overspend: false },
  ]);
});

Deno.test("changing a Category's default Limit does not rewrite a Month that already copied it", () => {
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

Deno.test("the User can override this Month's Limit without changing the default", () => {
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

Deno.test("the User can override this Month's Target without changing the default", () => {
  let now = new Date("2026-09-04T10:00:00Z");
  const ledger = createLedger({ now: () => now });
  const etfs = ledger.createInvestmentCategory(ada, { name: "ETFs", defaultTarget: 500 });
  ledger.setMonthTarget(ada, etfs.id, 350);

  expect(ledger.snapshot(ada).targets).toEqual([
    { categoryId: etfs.id, target: 350, invested: 0, success: false },
  ]);
  expect(ledger.snapshot(ada).investmentCategories[0]?.defaultTarget).toBe(500);

  now = new Date("2026-10-04T10:00:00Z");
  expect(ledger.snapshot(ada).targets).toEqual([
    { categoryId: etfs.id, target: 500, invested: 0, success: false },
  ]);
});

Deno.test("this Month's Limit can be set for a named Month", () => {
  const ledger = createLedger({ now: () => new Date("2026-10-04T10:00:00Z") });
  const groceries = ledger.createExpenseCategory(ada, { name: "Groceries", defaultLimit: 400 });
  ledger.setMonthLimit(ada, groceries.id, 350, { year: 2026, month: 9 });

  expect(ledger.snapshot(ada, { year: 2026, month: 9 }).limits[0]?.limit).toBe(350);
  expect(ledger.snapshot(ada).limits[0]?.limit).toBe(400);
});

Deno.test("this Month's Target can be set for a named Month", () => {
  const ledger = createLedger({ now: () => new Date("2026-10-04T10:00:00Z") });
  const etfs = ledger.createInvestmentCategory(ada, { name: "ETFs", defaultTarget: 500 });
  ledger.setMonthTarget(ada, etfs.id, 200, { year: 2026, month: 9 });

  expect(ledger.snapshot(ada, { year: 2026, month: 9 }).targets[0]?.target).toBe(200);
  expect(ledger.snapshot(ada).targets[0]?.target).toBe(500);
});

Deno.test("this Month shows overspend when Expenses in a Category exceed that Month's Limit", () => {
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

Deno.test("this Month lists only Expenses whose date falls in the User's calendar month", () => {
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

Deno.test("an Expense must belong to an existing Expense Category on that User's books", () => {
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

Deno.test("the User can edit an Expense Category", () => {
  const ledger = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  const groceries = ledger.createExpenseCategory(ada, { name: "Groceries" });

  expect(ledger.editExpenseCategory(ada, groceries.id, { name: "Food" }).name).toBe("Food");
  expect(ledger.snapshot(ada).categories).toEqual([
    { id: groceries.id, name: "Food", defaultLimit: 0, archived: false },
  ]);
});

Deno.test("the User can edit an Expense", () => {
  const ledger = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  const groceries = ledger.createExpenseCategory(ada, { name: "Groceries" });
  const transit = ledger.createExpenseCategory(ada, { name: "Transit" });
  const expense = ledger.addExpense(ada, {
    categoryId: groceries.id,
    amount: 12.5,
    date: "2026-09-04",
    description: "market",
  });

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
  expect(ledger.snapshot(ada).expenses).toEqual([edited]);
  expect(ledger.snapshot(ada).remainder).toBe(-3.2);
  expect(ledger.snapshot(ada).limits).toEqual([
    { categoryId: groceries.id, limit: 0, spent: 0, overspend: false },
    { categoryId: transit.id, limit: 0, spent: 3.2, overspend: true },
  ]);
});

Deno.test("the User can delete an Expense", () => {
  const ledger = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  const groceries = ledger.createExpenseCategory(ada, { name: "Groceries" });
  const expense = ledger.addExpense(ada, {
    categoryId: groceries.id,
    amount: 12.5,
    date: "2026-09-04",
    description: "market",
  });

  ledger.deleteExpense(ada, expense.id);
  expect(ledger.snapshot(ada).expenses).toEqual([]);
  expect(() => ledger.deleteExpense(ada, expense.id)).toThrow(UnknownExpenseError);
});

Deno.test("a blank Category name is refused", () => {
  const ledger = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  const groceries = ledger.createExpenseCategory(ada, { name: "Groceries" });

  expect(() => ledger.createExpenseCategory(ada, { name: "  " })).toThrow(InvalidNameError);
  expect(() => ledger.editExpenseCategory(ada, groceries.id, { name: "" })).toThrow(
    InvalidNameError,
  );
  expect(ledger.snapshot(ada).categories.map((category) => category.name)).toEqual(["Groceries"]);
});

Deno.test("a duplicate Category name is refused", () => {
  const ledger = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  ledger.createExpenseCategory(ada, { name: "Groceries" });

  expect(() => ledger.createExpenseCategory(ada, { name: "Groceries" })).toThrow(
    DuplicateCategoryError,
  );
  expect(ledger.snapshot(ada).categories).toHaveLength(1);
});

Deno.test("a non-positive Expense amount is refused", () => {
  const ledger = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  const groceries = ledger.createExpenseCategory(ada, { name: "Groceries" });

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

Deno.test("a negative Limit is refused", () => {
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

Deno.test("imported books keep prior Months in Opening", () => {
  const source = createLedger({ now: () => new Date("2026-05-10T10:00:00Z") });
  const groceries = source.createExpenseCategory(ada, { name: "Groceries", defaultLimit: 400 });
  source.setOpening(ada, 1000);
  source.addExpense(ada, {
    categoryId: groceries.id,
    amount: 200,
    date: "2026-05-10",
    description: "lidl",
  });
  const books = source.exportBooks(ada);

  const dest = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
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
  const ledger = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  const groceries = ledger.createExpenseCategory(ada, { name: "Groceries" });
  const rent = ledger.createExpenseCategory(ada, { name: "Rent" });
  const travel = ledger.createExpenseCategory(ada, { name: "Travel" });

  ledger.reorderCategories(ada, "expense", [rent.id, travel.id, groceries.id]);

  expect(ledger.snapshot(ada).categories.map((category) => category.name)).toEqual([
    "Rent",
    "Travel",
    "Groceries",
  ]);
});

Deno.test("reordering leaves unlisted Categories after the ones the User named", () => {
  const ledger = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  const groceries = ledger.createExpenseCategory(ada, { name: "Groceries" });
  const rent = ledger.createExpenseCategory(ada, { name: "Rent" });
  ledger.createExpenseCategory(ada, { name: "Travel" });

  ledger.reorderCategories(ada, "expense", [rent.id, groceries.id]);

  expect(ledger.snapshot(ada).categories.map((category) => category.name)).toEqual([
    "Rent",
    "Groceries",
    "Travel",
  ]);
});

Deno.test("reordering an unknown Category is refused and leaves the order alone", () => {
  const ledger = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  const groceries = ledger.createExpenseCategory(ada, { name: "Groceries" });
  const rent = ledger.createExpenseCategory(ada, { name: "Rent" });

  expect(() => ledger.reorderCategories(ada, "expense", [rent.id, "nope"])).toThrow(
    UnknownCategoryError,
  );
  expect(() => ledger.reorderCategories(ada, "investment", [rent.id])).toThrow(
    UnknownInvestmentCategoryError,
  );
  expect(ledger.snapshot(ada).categories.map((category) => category.id)).toEqual([
    groceries.id,
    rent.id,
  ]);
});

Deno.test("the User can put their Investment Categories in their own order", () => {
  const ledger = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  const etfs = ledger.createInvestmentCategory(ada, { name: "ETFs" });
  const crypto = ledger.createInvestmentCategory(ada, { name: "Crypto" });

  ledger.reorderCategories(ada, "investment", [crypto.id, etfs.id]);

  expect(ledger.snapshot(ada).investmentCategories.map((category) => category.name)).toEqual([
    "Crypto",
    "ETFs",
  ]);
});

Deno.test("an order the User chose survives export and import", () => {
  const source = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  const groceries = source.createExpenseCategory(ada, { name: "Groceries" });
  const rent = source.createExpenseCategory(ada, { name: "Rent" });
  source.reorderCategories(ada, "expense", [rent.id, groceries.id]);

  const dest = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  dest.importBooks(ada, source.exportBooks(ada));

  expect(dest.snapshot(ada).categories.map((category) => category.name)).toEqual([
    "Rent",
    "Groceries",
  ]);
});

Deno.test("turning an Expense Category into an Investment Category brings its Transactions along", () => {
  const ledger = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  const crypto = ledger.createExpenseCategory(ada, { name: "Crypto", defaultLimit: 400 });
  ledger.addExpense(ada, {
    categoryId: crypto.id,
    amount: 250,
    date: "2026-09-04",
    description: "btc",
  });

  ledger.changeCategoryKind(ada, crypto.id, "investment");

  const snapshot = ledger.snapshot(ada);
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
  const ledger = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  const crypto = ledger.createExpenseCategory(ada, { name: "Crypto" });
  ledger.setOpening(ada, 1000);
  ledger.addExpense(ada, {
    categoryId: crypto.id,
    amount: 250,
    date: "2026-09-04",
    description: "btc",
  });
  const before = ledger.snapshot(ada);

  ledger.changeCategoryKind(ada, crypto.id, "investment");

  const after = ledger.snapshot(ada);
  expect(after.remainder).toBe(before.remainder);
  expect(after.closing).toBe(before.closing);
});

Deno.test("a Month's own Limit becomes that Month's Target when the kind changes", () => {
  const ledger = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  const crypto = ledger.createExpenseCategory(ada, { name: "Crypto", defaultLimit: 400 });
  ledger.setMonthLimit(ada, crypto.id, 900);

  ledger.changeCategoryKind(ada, crypto.id, "investment");

  expect(ledger.snapshot(ada).targets).toEqual([
    { categoryId: crypto.id, target: 900, invested: 0, success: false },
  ]);
});

Deno.test("turning an Investment Category into an Expense Category brings its Transactions along", () => {
  const ledger = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  const gadgets = ledger.createInvestmentCategory(ada, { name: "Gadgets", defaultTarget: 300 });
  ledger.addInvestment(ada, {
    categoryId: gadgets.id,
    amount: 450,
    date: "2026-09-04",
    description: "laptop",
  });

  ledger.changeCategoryKind(ada, gadgets.id, "expense");

  const snapshot = ledger.snapshot(ada);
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
  const ledger = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  const expenseTravel = ledger.createExpenseCategory(ada, { name: "Travel" });
  ledger.createInvestmentCategory(ada, { name: "travel" });

  expect(() => ledger.changeCategoryKind(ada, expenseTravel.id, "investment")).toThrow(
    DuplicateInvestmentCategoryError,
  );
  expect(ledger.snapshot(ada).categories).toEqual([
    { id: expenseTravel.id, name: "Travel", defaultLimit: 0, archived: false },
  ]);
});

Deno.test("changing an unknown Category's kind is refused", () => {
  const ledger = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  expect(() => ledger.changeCategoryKind(ada, "nope", "investment")).toThrow(UnknownCategoryError);
  expect(() => ledger.changeCategoryKind(ada, "nope", "expense")).toThrow(
    UnknownInvestmentCategoryError,
  );
});

Deno.test("changing a Category to the kind it already has does nothing", () => {
  const ledger = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  const groceries = ledger.createExpenseCategory(ada, { name: "Groceries", defaultLimit: 400 });

  ledger.changeCategoryKind(ada, groceries.id, "expense");

  expect(ledger.snapshot(ada).categories).toEqual([
    { id: groceries.id, name: "Groceries", defaultLimit: 400, archived: false },
  ]);
  expect(ledger.snapshot(ada).investmentCategories).toEqual([]);
});

Deno.test("an archived Category leaves the Month list and waits under archived", () => {
  const ledger = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  const gym = ledger.createExpenseCategory(ada, { name: "Gym", defaultLimit: 50 });
  ledger.createExpenseCategory(ada, { name: "Groceries", defaultLimit: 400 });

  ledger.setCategoryArchived(ada, gym.id, true);

  const snapshot = ledger.snapshot(ada);
  expect(snapshot.categories.map((category) => category.name)).toEqual(["Groceries"]);
  expect(snapshot.archivedCategories).toEqual([
    { id: gym.id, name: "Gym", defaultLimit: 50, archived: true },
  ]);
  expect(snapshot.limits.map((limit) => limit.categoryId)).not.toContain(gym.id);
});

Deno.test("a Month that still holds the archived Category's Expenses keeps showing it", () => {
  const ledger = createLedger({ now: () => new Date("2026-10-04T10:00:00Z") });
  const gym = ledger.createExpenseCategory(ada, { name: "Gym", defaultLimit: 50 });
  ledger.addExpense(ada, {
    categoryId: gym.id,
    amount: 30,
    date: "2026-09-12",
    description: "day pass",
  });

  ledger.setCategoryArchived(ada, gym.id, true);

  expect(ledger.snapshot(ada).categories).toEqual([]);
  const september = ledger.snapshot(ada, { year: 2026, month: 9 });
  expect(september.categories).toEqual([
    { id: gym.id, name: "Gym", defaultLimit: 50, archived: true },
  ]);
  expect(september.limits).toEqual([
    { categoryId: gym.id, limit: 50, spent: 30, overspend: false },
  ]);
});

Deno.test("archiving a Category leaves Remainder and Closing where they were", () => {
  const ledger = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  const gym = ledger.createExpenseCategory(ada, { name: "Gym" });
  ledger.setOpening(ada, 1000);
  ledger.addExpense(ada, {
    categoryId: gym.id,
    amount: 30,
    date: "2026-09-12",
    description: "day pass",
  });
  const before = ledger.snapshot(ada);

  ledger.setCategoryArchived(ada, gym.id, true);

  const after = ledger.snapshot(ada);
  expect(after.remainder).toBe(before.remainder);
  expect(after.closing).toBe(before.closing);
  expect(after.expenses).toEqual(before.expenses);
});

Deno.test("unarchiving puts a Category back where it was in the list", () => {
  const ledger = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  const gym = ledger.createExpenseCategory(ada, { name: "Gym" });
  ledger.createExpenseCategory(ada, { name: "Groceries" });

  ledger.setCategoryArchived(ada, gym.id, true);
  ledger.setCategoryArchived(ada, gym.id, false);

  expect(ledger.snapshot(ada).categories.map((category) => category.name)).toEqual([
    "Gym",
    "Groceries",
  ]);
  expect(ledger.snapshot(ada).archivedCategories).toEqual([]);
});

Deno.test("an archived Investment Category leaves the Month list the same way", () => {
  const ledger = createLedger({ now: () => new Date("2026-10-04T10:00:00Z") });
  const coins = ledger.createInvestmentCategory(ada, { name: "Coins", defaultTarget: 100 });
  ledger.addInvestment(ada, {
    categoryId: coins.id,
    amount: 40,
    date: "2026-09-12",
    description: "buy",
  });

  ledger.setCategoryArchived(ada, coins.id, true);

  expect(ledger.snapshot(ada).investmentCategories).toEqual([]);
  expect(ledger.snapshot(ada).archivedInvestmentCategories).toEqual([
    { id: coins.id, name: "Coins", defaultTarget: 100, archived: true },
  ]);
  expect(ledger.snapshot(ada, { year: 2026, month: 9 }).investmentCategories).toEqual([
    { id: coins.id, name: "Coins", defaultTarget: 100, archived: true },
  ]);
});

Deno.test("archiving an unknown Category is refused", () => {
  const ledger = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  expect(() => ledger.setCategoryArchived(ada, "nope", true)).toThrow(UnknownCategoryError);
});

Deno.test("an archived Category keeps its name reserved and survives a kind change", () => {
  const ledger = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  const gym = ledger.createExpenseCategory(ada, { name: "Gym" });
  ledger.setCategoryArchived(ada, gym.id, true);

  expect(() => ledger.createExpenseCategory(ada, { name: "gym" })).toThrow(DuplicateCategoryError);

  ledger.changeCategoryKind(ada, gym.id, "investment");
  expect(ledger.snapshot(ada).archivedInvestmentCategories).toEqual([
    { id: gym.id, name: "Gym", defaultTarget: 0, archived: true },
  ]);
});

Deno.test("an archived Category survives export and import", () => {
  const source = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  const gym = source.createExpenseCategory(ada, { name: "Gym" });
  source.createExpenseCategory(ada, { name: "Groceries" });
  source.setCategoryArchived(ada, gym.id, true);

  const dest = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  dest.importBooks(ada, source.exportBooks(ada));

  expect(dest.snapshot(ada).categories.map((category) => category.name)).toEqual(["Groceries"]);
  expect(dest.snapshot(ada).archivedCategories.map((category) => category.name)).toEqual(["Gym"]);
});

Deno.test("reordering live Categories leaves an archived one where it was", () => {
  const ledger = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
  const gym = ledger.createExpenseCategory(ada, { name: "Gym" });
  const groceries = ledger.createExpenseCategory(ada, { name: "Groceries" });
  const rent = ledger.createExpenseCategory(ada, { name: "Rent" });
  ledger.setCategoryArchived(ada, gym.id, true);

  ledger.reorderCategories(ada, "expense", [rent.id, groceries.id]);

  ledger.setCategoryArchived(ada, gym.id, false);
  expect(ledger.snapshot(ada).categories.map((category) => category.name)).toEqual([
    "Gym",
    "Rent",
    "Groceries",
  ]);
});

Deno.test("books imported without archived are live", () => {
  const dest = createLedger({ now: () => new Date("2026-09-04T10:00:00Z") });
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
