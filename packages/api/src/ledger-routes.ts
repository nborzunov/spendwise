import {
  DuplicateCategoryError,
  DuplicateInvestmentCategoryError,
  emptyBooks,
  InvalidAmountError,
  InvalidCategoryKindError,
  InvalidLimitError,
  InvalidNameError,
  InvalidOpeningError,
  InvalidTargetError,
  monthInTimezone,
  requireCategoryKind,
  UnknownCategoryError,
  UnknownExpenseError,
  UnknownFeatureError,
  UnknownIncomeError,
  UnknownInvestmentCategoryError,
  UnknownInvestmentError,
  viewMonth,
  type Month,
  type User,
} from "@finance-tracker/domain";
import type { Context, Hono } from "jsr:@hono/hono";
import type { BooksStore } from "./books-store.ts";
import type { Database } from "./database.ts";
import {
  changeCategoryKind as changeCategoryKindUseCase,
  createExpenseCategory as createExpenseCategoryUseCase,
  createInvestmentCategory as createInvestmentCategoryUseCase,
  editExpenseCategory as editExpenseCategoryUseCase,
  editInvestmentCategory as editInvestmentCategoryUseCase,
  reorderCategories as reorderCategoriesUseCase,
  setCategoryArchived as setCategoryArchivedUseCase,
} from "./categories.ts";
import {
  addExpense as addExpenseUseCase,
  deleteExpense as deleteExpenseUseCase,
  editExpense as editExpenseUseCase,
} from "./expenses.ts";
import {
  addIncome as addIncomeUseCase,
  clearRecurrentIncome as clearRecurrentUseCase,
  deleteIncome as deleteIncomeUseCase,
  editIncome as editIncomeUseCase,
  setRecurrentIncome as setRecurrentUseCase,
} from "./income.ts";
import { setOpening as setOpeningUseCase } from "./cash.ts";
import { setFeature as setFeatureUseCase } from "./features.ts";
import {
  addInvestment as addInvestmentUseCase,
  deleteInvestment as deleteInvestmentUseCase,
  editInvestment as editInvestmentUseCase,
} from "./investments.ts";
import { setMonthLimit as setMonthLimitUseCase, setMonthTarget as setMonthTargetUseCase } from "./limits.ts";

export function mountLedgerRoutes(
  app: Hono,
  options: {
    store: BooksStore & Database;
    sessionUser(context: Context): Promise<User | undefined>;
    now?: () => Date;
  },
): void {
  const { store, sessionUser } = options;
  const now = options.now ?? (() => new Date());
  const writes = new Map<string, Promise<void>>();

  app.get("/ledger", readMonth);
  app.post("/expense-categories", postExpenseCategory);
  app.patch("/expense-categories/:id", patchExpenseCategory);
  app.post("/investment-categories", postInvestmentCategory);
  app.patch("/investment-categories/:id", patchInvestmentCategory);
  app.put("/category-order", putCategoryOrder);
  app.patch("/categories/:id/kind", patchCategoryKind);
  app.patch("/categories/:id/archived", patchCategoryArchived);
  app.patch("/month-limits/:categoryId", patchMonthLimit);
  app.patch("/month-targets/:categoryId", patchMonthTarget);
  app.put("/opening", putOpening);
  app.patch("/features/:id", patchFeature);
  app.post("/expenses", postExpense);
  app.patch("/expenses/:id", patchExpense);
  app.delete("/expenses/:id", removeExpense);
  app.post("/investments", postInvestment);
  app.patch("/investments/:id", patchInvestment);
  app.delete("/investments/:id", removeInvestment);
  app.post("/incomes", postIncome);
  app.patch("/incomes/:id", patchIncome);
  app.delete("/incomes/:id", removeIncome);
  app.put("/recurrent-income", putRecurrentIncome);
  app.delete("/recurrent-income", removeRecurrentIncome);

  async function readMonth(context: Context) {
    const user = await sessionUser(context);
    if (!user) {
      return context.json({ error: "signed out" }, 401);
    }
    return writeInTurn(user.id, async () => {
      const books = (await store.loadBooks(user.id)) ?? emptyBooks();
      const viewed = viewMonth(books, user.timezone, now(), monthFromQuery(context));
      // First open of a Month stores default Limits and Targets for Categories in that Month.
      await store.saveBooks(user.id, viewed.books);
      return context.json(viewed.snapshot);
    });
  }

  async function postExpenseCategory(context: Context) {
    return mutateRow(context, async (user, body, key) => {
      return await createExpenseCategoryUseCase(store, user.id, categoryFields(body), key);
    });
  }

  async function patchExpenseCategory(context: Context) {
    return mutateRow(context, async (user, body, key) => {
      return await editExpenseCategoryUseCase(
        store,
        user.id,
        context.req.param("id") ?? "",
        categoryFields(body),
        key,
      );
    });
  }

  async function postInvestmentCategory(context: Context) {
    return mutateRow(context, async (user, body, key) => {
      return await createInvestmentCategoryUseCase(
        store,
        user.id,
        investmentCategoryFields(body),
        key,
      );
    });
  }

  async function patchInvestmentCategory(context: Context) {
    return mutateRow(context, async (user, body, key) => {
      return await editInvestmentCategoryUseCase(
        store,
        user.id,
        context.req.param("id") ?? "",
        investmentCategoryFields(body),
        key,
      );
    });
  }

  async function putCategoryOrder(context: Context) {
    return mutateRow(context, async (user, body, key) => {
      await reorderCategoriesUseCase(
        store,
        user.id,
        requireCategoryKind(body.kind),
        stringListField(body, "ids"),
        key,
      );
      return {};
    });
  }

  async function patchCategoryKind(context: Context) {
    return mutateRow(context, async (user, body, key) => {
      await changeCategoryKindUseCase(
        store,
        user.id,
        context.req.param("id") ?? "",
        requireCategoryKind(body.kind),
        key,
      );
      return {};
    });
  }

  async function patchCategoryArchived(context: Context) {
    return mutateRow(context, async (user, body, key) => {
      await setCategoryArchivedUseCase(
        store,
        user.id,
        context.req.param("id") ?? "",
        body.archived === true,
        key,
      );
      return {};
    });
  }

  async function patchMonthLimit(context: Context) {
    return mutateRow(context, async (user, body, key) => {
      const month = monthFromBody(body) ?? monthInTimezone(now(), user.timezone);
      await setMonthLimitUseCase(
        store,
        user.id,
        context.req.param("categoryId") ?? "",
        numberField(body, "limit"),
        month,
        key,
      );
      return {};
    });
  }

  async function patchMonthTarget(context: Context) {
    return mutateRow(context, async (user, body, key) => {
      const month = monthFromBody(body) ?? monthInTimezone(now(), user.timezone);
      await setMonthTargetUseCase(
        store,
        user.id,
        context.req.param("categoryId") ?? "",
        numberField(body, "target"),
        month,
        key,
      );
      return {};
    });
  }

  async function putOpening(context: Context) {
    return mutateRow(context, async (user, body, key) => {
      await setOpeningUseCase(store, user.id, numberField(body, "opening"), key);
      return {};
    });
  }

  async function patchFeature(context: Context) {
    return mutateRow(context, async (user, body, key) => {
      await setFeatureUseCase(
        store,
        user.id,
        context.req.param("id") ?? "",
        body.enabled !== false,
        key,
      );
      return {};
    });
  }

  async function postExpense(context: Context) {
    return mutateRow(context, async (user, body, key) => {
      return await addExpenseUseCase(store, user.id, expenseFields(body), key);
    });
  }

  async function patchExpense(context: Context) {
    return mutateRow(context, async (user, body, key) => {
      return await editExpenseUseCase(
        store,
        user.id,
        context.req.param("id") ?? "",
        expenseFields(body),
        key,
      );
    });
  }

  async function removeExpense(context: Context) {
    return mutateRow(context, async (user, _body, key) => {
      await deleteExpenseUseCase(store, user.id, context.req.param("id") ?? "", key);
      return {};
    });
  }

  async function postInvestment(context: Context) {
    return mutateRow(context, async (user, body, key) => {
      return await addInvestmentUseCase(store, user.id, investmentFields(body), key);
    });
  }

  async function patchInvestment(context: Context) {
    return mutateRow(context, async (user, body, key) => {
      return await editInvestmentUseCase(
        store,
        user.id,
        context.req.param("id") ?? "",
        investmentFields(body),
        key,
      );
    });
  }

  async function removeInvestment(context: Context) {
    return mutateRow(context, async (user, _body, key) => {
      await deleteInvestmentUseCase(store, user.id, context.req.param("id") ?? "", key);
      return {};
    });
  }

  async function postIncome(context: Context) {
    return mutateRow(context, async (user, body, key) => {
      return await addIncomeUseCase(store, user.id, incomeFields(body), key);
    });
  }

  async function patchIncome(context: Context) {
    return mutateRow(context, async (user, body, key) => {
      return await editIncomeUseCase(
        store,
        user.id,
        context.req.param("id") ?? "",
        incomeFields(body),
        key,
      );
    });
  }

  async function removeIncome(context: Context) {
    return mutateRow(context, async (user, _body, key) => {
      await deleteIncomeUseCase(store, user.id, context.req.param("id") ?? "", key);
      return {};
    });
  }

  async function putRecurrentIncome(context: Context) {
    return mutateRow(context, async (user, body, key) => {
      return await setRecurrentUseCase(
        store,
        user.id,
        {
          amount: numberField(body, "amount"),
          description: stringField(body, "description"),
        },
        monthInTimezone(now(), user.timezone),
        key,
      );
    });
  }

  async function removeRecurrentIncome(context: Context) {
    return mutateRow(context, async (user, _body, key) => {
      await clearRecurrentUseCase(
        store,
        user.id,
        monthInTimezone(now(), user.timezone),
        key,
      );
      return {};
    });
  }

  async function mutateRow(
    context: Context,
    run: (
      user: User,
      body: Record<string, unknown>,
      key: string | undefined,
    ) => Promise<unknown>,
  ) {
    const user = await sessionUser(context);
    if (!user) {
      return context.json({ error: "signed out" }, 401);
    }
    const body = await readBody(context);
    const idempotencyKey = context.req.header("idempotency-key") || undefined;
    return writeInTurn(user.id, async () => {
      try {
        return context.json(await run(user, body, idempotencyKey));
      } catch (error) {
        return ledgerFailure(context, error);
      }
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
