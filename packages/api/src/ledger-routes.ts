import {
  DuplicateCategoryError,
  DuplicateInvestmentCategoryError,
  InvalidAmountError,
  InvalidCategoryKindError,
  InvalidLimitError,
  InvalidNameError,
  InvalidOpeningError,
  InvalidTargetError,
  requireCategoryKind,
  UnknownCategoryError,
  UnknownExpenseError,
  UnknownFeatureError,
  UnknownIncomeError,
  UnknownInvestmentCategoryError,
  UnknownInvestmentError,
  type Ledger,
  type Month,
  type User,
} from "@finance-tracker/domain";
import type { Context, Hono } from "jsr:@hono/hono";
import type { BooksStore } from "./books-store.ts";

export function mountLedgerRoutes(
  app: Hono,
  options: {
    ledger: Ledger;
    store: BooksStore;
    sessionUser(context: Context): Promise<User | undefined>;
  },
): void {
  const { ledger, store, sessionUser } = options;

  app.get("/ledger", readMonth);
  app.post("/expense-categories", createExpenseCategory);
  app.patch("/expense-categories/:id", editExpenseCategory);
  app.post("/investment-categories", createInvestmentCategory);
  app.patch("/investment-categories/:id", editInvestmentCategory);
  app.put("/category-order", reorderCategories);
  app.patch("/categories/:id/kind", changeCategoryKind);
  app.patch("/categories/:id/archived", setCategoryArchived);
  app.patch("/month-limits/:categoryId", setMonthLimit);
  app.patch("/month-targets/:categoryId", setMonthTarget);
  app.put("/opening", setOpening);
  app.patch("/features/:id", setFeature);
  app.post("/expenses", addExpense);
  app.patch("/expenses/:id", editExpense);
  app.delete("/expenses/:id", deleteExpense);
  app.post("/investments", addInvestment);
  app.patch("/investments/:id", editInvestment);
  app.delete("/investments/:id", deleteInvestment);
  app.post("/incomes", addIncome);
  app.patch("/incomes/:id", editIncome);
  app.delete("/incomes/:id", deleteIncome);
  app.put("/recurrent-income", setRecurrentIncome);
  app.delete("/recurrent-income", clearRecurrentIncome);

  async function readMonth(context: Context) {
    const user = await sessionUser(context);
    if (!user) {
      return context.json({ error: "signed out" }, 401);
    }
    return context.json(ledger.snapshot(user, monthFromQuery(context)));
  }

  function createExpenseCategory(context: Context) {
    return mutateLedger(context, (user, body) => {
      ledger.createExpenseCategory(user, categoryFields(body));
    });
  }

  function editExpenseCategory(context: Context) {
    return mutateLedger(context, (user, body) => {
      ledger.editExpenseCategory(user, context.req.param("id") ?? "", categoryFields(body));
    });
  }

  function createInvestmentCategory(context: Context) {
    return mutateLedger(context, (user, body) => {
      ledger.createInvestmentCategory(user, investmentCategoryFields(body));
    });
  }

  function editInvestmentCategory(context: Context) {
    return mutateLedger(context, (user, body) => {
      ledger.editInvestmentCategory(user, context.req.param("id") ?? "", investmentCategoryFields(body));
    });
  }

  function reorderCategories(context: Context) {
    return mutateLedger(context, (user, body) => {
      ledger.reorderCategories(user, requireCategoryKind(body.kind), stringListField(body, "ids"));
    });
  }

  function changeCategoryKind(context: Context) {
    return mutateLedger(context, (user, body) => {
      ledger.changeCategoryKind(user, context.req.param("id") ?? "", requireCategoryKind(body.kind));
    });
  }

  function setCategoryArchived(context: Context) {
    return mutateLedger(context, (user, body) => {
      ledger.setCategoryArchived(user, context.req.param("id") ?? "", body.archived === true);
    });
  }

  function setMonthLimit(context: Context) {
    return mutateLedger(context, (user, body) => {
      ledger.setMonthLimit(user, context.req.param("categoryId") ?? "", numberField(body, "limit"), monthFromBody(body));
    });
  }

  function setMonthTarget(context: Context) {
    return mutateLedger(context, (user, body) => {
      ledger.setMonthTarget(user, context.req.param("categoryId") ?? "", numberField(body, "target"), monthFromBody(body));
    });
  }

  function setOpening(context: Context) {
    return mutateLedger(context, (user, body) => {
      ledger.setOpening(user, numberField(body, "opening"));
    });
  }

  function setFeature(context: Context) {
    return mutateLedger(context, (user, body) => {
      ledger.setFeature(user, context.req.param("id") ?? "", body.enabled !== false);
    });
  }

  function addExpense(context: Context) {
    return mutateLedger(context, (user, body) => {
      ledger.addExpense(user, expenseFields(body));
    });
  }

  function editExpense(context: Context) {
    return mutateLedger(context, (user, body) => {
      ledger.editExpense(user, context.req.param("id") ?? "", expenseFields(body));
    });
  }

  function deleteExpense(context: Context) {
    return mutateLedger(context, (user) => {
      ledger.deleteExpense(user, context.req.param("id") ?? "");
    });
  }

  function addInvestment(context: Context) {
    return mutateLedger(context, (user, body) => {
      ledger.addInvestment(user, investmentFields(body));
    });
  }

  function editInvestment(context: Context) {
    return mutateLedger(context, (user, body) => {
      ledger.editInvestment(user, context.req.param("id") ?? "", investmentFields(body));
    });
  }

  function deleteInvestment(context: Context) {
    return mutateLedger(context, (user) => {
      ledger.deleteInvestment(user, context.req.param("id") ?? "");
    });
  }

  function addIncome(context: Context) {
    return mutateLedger(context, (user, body) => {
      ledger.addIncome(user, incomeFields(body));
    });
  }

  function editIncome(context: Context) {
    return mutateLedger(context, (user, body) => {
      ledger.editIncome(user, context.req.param("id") ?? "", incomeFields(body));
    });
  }

  function deleteIncome(context: Context) {
    return mutateLedger(context, (user) => {
      ledger.deleteIncome(user, context.req.param("id") ?? "");
    });
  }

  function setRecurrentIncome(context: Context) {
    return mutateLedger(context, (user, body) => {
      ledger.setRecurrentIncome(user, {
        amount: numberField(body, "amount"),
        description: stringField(body, "description"),
      });
    });
  }

  function clearRecurrentIncome(context: Context) {
    return mutateLedger(context, (user) => {
      ledger.clearRecurrentIncome(user);
    });
  }

  async function mutateLedger(context: Context, run: (user: User, body: Record<string, unknown>) => void) {
    const user = await sessionUser(context);
    if (!user) {
      return context.json({ error: "signed out" }, 401);
    }
    const body = await readBody(context);
    try {
      run(user, body);
    } catch (error) {
      return ledgerFailure(context, error);
    }
    await store.saveBooks(user.id, ledger.exportBooks(user));
    return context.json(ledger.snapshot(user));
  }
}

function categoryFields(body: Record<string, unknown>): { name: string; defaultLimit?: number } {
  return {
    name: stringField(body, "name"),
    defaultLimit: "defaultLimit" in body ? numberField(body, "defaultLimit") : undefined,
  };
}

function investmentCategoryFields(body: Record<string, unknown>): {
  name: string;
  defaultTarget?: number;
} {
  return {
    name: stringField(body, "name"),
    defaultTarget: "defaultTarget" in body ? numberField(body, "defaultTarget") : undefined,
  };
}

function expenseFields(body: Record<string, unknown>): {
  categoryId: string;
  amount: number;
  date: string;
  description: string;
} {
  return {
    categoryId: stringField(body, "categoryId"),
    amount: numberField(body, "amount"),
    date: stringField(body, "date"),
    description: stringField(body, "description"),
  };
}

function investmentFields(body: Record<string, unknown>): {
  categoryId: string;
  amount: number;
  date: string;
  description: string;
} {
  return {
    categoryId: stringField(body, "categoryId"),
    amount: numberField(body, "amount"),
    date: stringField(body, "date"),
    description: stringField(body, "description"),
  };
}

function incomeFields(body: Record<string, unknown>): {
  amount: number;
  date: string;
  description: string;
} {
  return {
    amount: numberField(body, "amount"),
    date: stringField(body, "date"),
    description: stringField(body, "description"),
  };
}

function ledgerFailure(
  context: { json: (body: { error: string }, status: 400 | 404) => Response },
  error: unknown,
) {
  if (
    error instanceof InvalidAmountError ||
    error instanceof InvalidLimitError ||
    error instanceof InvalidOpeningError ||
    error instanceof InvalidTargetError ||
    error instanceof InvalidNameError ||
    error instanceof InvalidCategoryKindError ||
    error instanceof DuplicateCategoryError ||
    error instanceof DuplicateInvestmentCategoryError
  ) {
    return context.json({ error: error.message }, 400);
  }
  if (
    error instanceof UnknownCategoryError ||
    error instanceof UnknownInvestmentCategoryError ||
    error instanceof UnknownExpenseError ||
    error instanceof UnknownIncomeError ||
    error instanceof UnknownInvestmentError ||
    error instanceof UnknownFeatureError
  ) {
    return context.json({ error: error.message }, 404);
  }
  throw error;
}

async function readBody(context: { req: { json: () => Promise<unknown> } }): Promise<Record<string, unknown>> {
  const body = await context.req.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return {};
  }
  return body as Record<string, unknown>;
}

function stringField(body: Record<string, unknown>, key: string): string {
  const value = body[key];
  return typeof value === "string" ? value : "";
}

function numberField(body: Record<string, unknown>, key: string): number {
  const value = body[key];
  return typeof value === "number" ? value : Number.NaN;
}

function stringListField(body: Record<string, unknown>, key: string): string[] {
  const value = body[key];
  return Array.isArray(value) ? value.filter((item) => typeof item === "string") : [];
}

function monthFromQuery(context: { req: { query: (key: string) => string | undefined } }): Month | undefined {
  return parseMonth(context.req.query("year"), context.req.query("month"));
}

function monthFromBody(body: Record<string, unknown>): Month | undefined {
  return parseMonth(body.year, body.month);
}

function parseMonth(yearValue: unknown, monthValue: unknown): Month | undefined {
  const year = typeof yearValue === "number" ? yearValue : Number(yearValue);
  const month = typeof monthValue === "number" ? monthValue : Number(monthValue);
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    return undefined;
  }
  return { year, month };
}
