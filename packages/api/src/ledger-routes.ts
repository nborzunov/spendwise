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
  const writes = new Map<string, Promise<void>>();

  app.get("/ledger", readMonth);
  app.post("/expense-categories", createExpenseCategory);
  app.patch("/expense-categories/:id", function editExpenseCategory(context) {
    return mutateLedger(context, (user, body) => {
      ledger.editExpenseCategory(user, context.req.param("id"), categoryFields(body));
    });
  });
  app.post("/investment-categories", createInvestmentCategory);
  app.patch("/investment-categories/:id", function editInvestmentCategory(context) {
    return mutateLedger(context, (user, body) => {
      ledger.editInvestmentCategory(user, context.req.param("id"), investmentCategoryFields(body));
    });
  });
  app.put("/category-order", reorderCategories);
  app.patch("/categories/:id/kind", function changeCategoryKind(context) {
    return mutateLedger(context, (user, body) => {
      ledger.changeCategoryKind(user, context.req.param("id"), requireCategoryKind(body.kind));
    });
  });
  app.patch("/categories/:id/archived", function setCategoryArchived(context) {
    return mutateLedger(context, (user, body) => {
      ledger.setCategoryArchived(user, context.req.param("id"), body.archived === true);
    });
  });
  app.patch("/month-limits/:categoryId", function setMonthLimit(context) {
    return mutateLedger(context, (user, body) => {
      ledger.setMonthLimit(user, context.req.param("categoryId"), numberField(body, "limit"), monthFromBody(body));
    });
  });
  app.patch("/month-targets/:categoryId", function setMonthTarget(context) {
    return mutateLedger(context, (user, body) => {
      ledger.setMonthTarget(user, context.req.param("categoryId"), numberField(body, "target"), monthFromBody(body));
    });
  });
  app.put("/opening", setOpening);
  app.patch("/features/:id", function setFeature(context) {
    return mutateLedger(context, (user, body) => {
      ledger.setFeature(user, context.req.param("id"), body.enabled !== false);
    });
  });
  app.post("/expenses", addExpense);
  app.patch("/expenses/:id", function editExpense(context) {
    return mutateLedger(context, (user, body) => {
      ledger.editExpense(user, context.req.param("id"), expenseFields(body));
    });
  });
  app.delete("/expenses/:id", function deleteExpense(context) {
    return mutateLedger(context, (user) => {
      ledger.deleteExpense(user, context.req.param("id"));
    });
  });
  app.post("/investments", addInvestment);
  app.patch("/investments/:id", function editInvestment(context) {
    return mutateLedger(context, (user, body) => {
      ledger.editInvestment(user, context.req.param("id"), investmentFields(body));
    });
  });
  app.delete("/investments/:id", function deleteInvestment(context) {
    return mutateLedger(context, (user) => {
      ledger.deleteInvestment(user, context.req.param("id"));
    });
  });
  app.post("/incomes", addIncome);
  app.patch("/incomes/:id", function editIncome(context) {
    return mutateLedger(context, (user, body) => {
      ledger.editIncome(user, context.req.param("id"), incomeFields(body));
    });
  });
  app.delete("/incomes/:id", function deleteIncome(context) {
    return mutateLedger(context, (user) => {
      ledger.deleteIncome(user, context.req.param("id"));
    });
  });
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

  function createInvestmentCategory(context: Context) {
    return mutateLedger(context, (user, body) => {
      ledger.createInvestmentCategory(user, investmentCategoryFields(body));
    });
  }

  function reorderCategories(context: Context) {
    return mutateLedger(context, (user, body) => {
      ledger.reorderCategories(user, requireCategoryKind(body.kind), stringListField(body, "ids"));
    });
  }

  function setOpening(context: Context) {
    return mutateLedger(context, (user, body) => {
      ledger.setOpening(user, numberField(body, "opening"));
    });
  }

  function addExpense(context: Context) {
    return mutateLedger(context, (user, body) => {
      ledger.addExpense(user, expenseFields(body));
    });
  }

  function addInvestment(context: Context) {
    return mutateLedger(context, (user, body) => {
      ledger.addInvestment(user, investmentFields(body));
    });
  }

  function addIncome(context: Context) {
    return mutateLedger(context, (user, body) => {
      ledger.addIncome(user, incomeFields(body));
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
    const idempotencyKey = context.req.header("idempotency-key") || undefined;
    // A save writes the whole books snapshot. The next change waits until that
    // write finishes, so an earlier snapshot cannot replace a later one.
    return writeInTurn(user.id, async () => {
      if (idempotencyKey && (await store.hasIdempotencyKey(user.id, idempotencyKey))) {
        return context.json(ledger.snapshot(user));
      }
      try {
        run(user, body);
      } catch (error) {
        return ledgerFailure(context, error);
      }
      await store.saveBooks(user.id, ledger.exportBooks(user), idempotencyKey);
      return context.json(ledger.snapshot(user));
    });
  }

  function writeInTurn(userId: string, write: () => Promise<Response>): Promise<Response> {
    const previous = writes.get(userId) ?? Promise.resolve();
    const done = previous.catch(() => undefined).then(write);
    writes.set(
      userId,
      done.then(
        () => undefined,
        () => undefined,
      ),
    );
    return done;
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
