import {
  DuplicateCategoryError,
  DuplicateInvestmentCategoryError,
  InvalidAmountError,
  InvalidCategoryKindError,
  InvalidLimitError,
  InvalidNameError,
  InvalidOpeningError,
  InvalidTargetError,
  emptyBooks,
  featureCatalog,
  monthInTimezone,
  requireCategoryKind,
  UnknownCategoryError,
  UnknownExpenseError,
  UnknownFeatureError,
  UnknownIncomeError,
  UnknownInvestmentCategoryError,
  UnknownInvestmentError,
  type FeatureId,
  type Month,
  type User,
} from "@finance-tracker/domain";
import type { Context, Hono } from "jsr:@hono/hono";
import type { BooksStore } from "./books-store.ts";
import type { Database } from "./database.ts";
import { numberField, readBody, stringField, stringListField } from "./http.ts";
import {
  listMonthExpenses,
  listMonthIncomes,
  listMonthInvestments,
  loadRecurrentIncome,
  openMonthSummary,
} from "./month.ts";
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

  app.get("/months/:year/:month/summary", readMonthSummary);
  app.get("/expense-categories", listExpenseCategories);
  app.get("/expense-categories/:id", getExpenseCategory);
  app.get("/investment-categories", listInvestmentCategories);
  app.get("/investment-categories/:id", getInvestmentCategory);
  app.get("/expenses", listExpenses);
  app.get("/expenses/:id", getExpense);
  app.get("/investments", listInvestments);
  app.get("/investments/:id", getInvestment);
  app.get("/incomes", listIncomes);
  app.get("/incomes/:id", getIncome);
  app.get("/month-limits", listMonthLimits);
  app.get("/month-targets", listMonthTargets);
  app.get("/features", listFeatures);
  app.get("/recurrent-income", getRecurrentIncome);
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

  async function readMonthSummary(context: Context) {
    const user = await sessionUser(context);
    if (!user) {
      return context.json({ error: "signed out" }, 401);
    }
    const month = monthFromPath(context);
    if (!month) {
      return context.json({ error: "invalid month" }, 400);
    }
    return writeInTurn(user.id, async () => {
      const summary = await openMonthSummary(store, user.id, user.timezone, now(), month);
      return context.json(summary);
    });
  }

  async function listExpenseCategories(context: Context) {
    return readBooks(context, async (user) => {
      const books = (await store.loadBooks(user.id)) ?? emptyBooks();
      return { categories: books.categories };
    });
  }

  async function getExpenseCategory(context: Context) {
    return readBooks(context, async (user) => {
      const books = (await store.loadBooks(user.id)) ?? emptyBooks();
      const category = books.categories.find((entry) => entry.id === context.req.param("id"));
      if (!category) {
        return { error: "unknown expense category", status: 404 as const };
      }
      return { category };
    });
  }

  async function listInvestmentCategories(context: Context) {
    return readBooks(context, async (user) => {
      const books = (await store.loadBooks(user.id)) ?? emptyBooks();
      return { categories: books.investmentCategories };
    });
  }

  async function getInvestmentCategory(context: Context) {
    return readBooks(context, async (user) => {
      const books = (await store.loadBooks(user.id)) ?? emptyBooks();
      const category = books.investmentCategories.find(
        (entry) => entry.id === context.req.param("id"),
      );
      if (!category) {
        return { error: "unknown investment category", status: 404 as const };
      }
      return { category };
    });
  }

  async function listExpenses(context: Context) {
    return readBooks(context, async (user) => {
      const expenses = await listMonthExpenses(
        store,
        user.id,
        user.timezone,
        now(),
        monthFromQuery(context),
        context.req.query("categoryId") || undefined,
      );
      return { expenses };
    });
  }

  async function getExpense(context: Context) {
    return readBooks(context, async (user) => {
      const expense = await store.transaction((tx) =>
        tx.expenses.find(user.id, context.req.param("id") ?? ""),
      );
      if (!expense) {
        return { error: "unknown expense", status: 404 as const };
      }
      return { expense };
    });
  }

  async function listInvestments(context: Context) {
    return readBooks(context, async (user) => {
      const investments = await listMonthInvestments(
        store,
        user.id,
        user.timezone,
        now(),
        monthFromQuery(context),
        context.req.query("categoryId") || undefined,
      );
      return { investments };
    });
  }

  async function getInvestment(context: Context) {
    return readBooks(context, async (user) => {
      const investment = await store.transaction((tx) =>
        tx.investments.find(user.id, context.req.param("id") ?? ""),
      );
      if (!investment) {
        return { error: "unknown investment", status: 404 as const };
      }
      return { investment };
    });
  }

  async function listIncomes(context: Context) {
    return readBooks(context, async (user) => {
      const incomes = await listMonthIncomes(
        store,
        user.id,
        user.timezone,
        now(),
        monthFromQuery(context),
      );
      return { incomes };
    });
  }

  async function getIncome(context: Context) {
    return readBooks(context, async (user) => {
      const income = await store.transaction((tx) =>
        tx.incomes.find(user.id, context.req.param("id") ?? ""),
      );
      if (!income) {
        return { error: "unknown income", status: 404 as const };
      }
      return { income };
    });
  }

  async function listMonthLimits(context: Context) {
    return readBooks(context, async (user) => {
      // Caps with spent/overspend live on summary; this returns stored Month amounts only.
      const month = monthFromQuery(context) ?? monthInTimezone(now(), user.timezone);
      const amounts = await store.transaction((tx) => tx.limits.listLimits(user.id));
      return {
        limits: amounts.filter(
          (entry) => entry.month.year === month.year && entry.month.month === month.month,
        ),
      };
    });
  }

  async function listMonthTargets(context: Context) {
    return readBooks(context, async (user) => {
      const month = monthFromQuery(context) ?? monthInTimezone(now(), user.timezone);
      const amounts = await store.transaction((tx) => tx.limits.listTargets(user.id));
      return {
        targets: amounts.filter(
          (entry) => entry.month.year === month.year && entry.month.month === month.month,
        ),
      };
    });
  }

  async function listFeatures(context: Context) {
    return readBooks(context, async (user) => {
      const books = (await store.loadBooks(user.id)) ?? emptyBooks();
      return { features: featureCatalog(new Set<FeatureId>(books.disabledFeatures)) };
    });
  }

  async function getRecurrentIncome(context: Context) {
    return readBooks(context, async (user) => {
      return { recurrentIncome: await loadRecurrentIncome(store, user.id) };
    });
  }

  async function readBooks(
    context: Context,
    run: (
      user: User,
    ) => Promise<Record<string, unknown> | { error: string; status: 404 }>,
  ) {
    const user = await sessionUser(context);
    if (!user) {
      return context.json({ error: "signed out" }, 401);
    }
    const result = await run(user);
    if ("error" in result && "status" in result && result.status === 404) {
      return context.json({ error: result.error }, 404);
    }
    return context.json(result);
  }

  async function postExpenseCategory(context: Context) {
    return runCommand(context, async (user, body, key) => {
      return await createExpenseCategoryUseCase(store, user.id, categoryFields(body), key);
    });
  }

  async function patchExpenseCategory(context: Context) {
    return runCommand(context, async (user, body, key) => {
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
    return runCommand(context, async (user, body, key) => {
      return await createInvestmentCategoryUseCase(
        store,
        user.id,
        investmentCategoryFields(body),
        key,
      );
    });
  }

  async function patchInvestmentCategory(context: Context) {
    return runCommand(context, async (user, body, key) => {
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
    return runCommand(context, async (user, body, key) => {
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
    return runCommand(context, async (user, body, key) => {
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
    return runCommand(context, async (user, body, key) => {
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
    return runCommand(context, async (user, body, key) => {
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
    return runCommand(context, async (user, body, key) => {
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
    return runCommand(context, async (user, body, key) => {
      await setOpeningUseCase(store, user.id, numberField(body, "opening"), key);
      return {};
    });
  }

  async function patchFeature(context: Context) {
    return runCommand(context, async (user, body, key) => {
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
    return runCommand(context, async (user, body, key) => {
      return await addExpenseUseCase(store, user.id, expenseFields(body), key);
    });
  }

  async function patchExpense(context: Context) {
    return runCommand(context, async (user, body, key) => {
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
    return runCommand(context, async (user, _body, key) => {
      await deleteExpenseUseCase(store, user.id, context.req.param("id") ?? "", key);
      return {};
    });
  }

  async function postInvestment(context: Context) {
    return runCommand(context, async (user, body, key) => {
      return await addInvestmentUseCase(store, user.id, investmentFields(body), key);
    });
  }

  async function patchInvestment(context: Context) {
    return runCommand(context, async (user, body, key) => {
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
    return runCommand(context, async (user, _body, key) => {
      await deleteInvestmentUseCase(store, user.id, context.req.param("id") ?? "", key);
      return {};
    });
  }

  async function postIncome(context: Context) {
    return runCommand(context, async (user, body, key) => {
      return await addIncomeUseCase(store, user.id, incomeFields(body), key);
    });
  }

  async function patchIncome(context: Context) {
    return runCommand(context, async (user, body, key) => {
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
    return runCommand(context, async (user, _body, key) => {
      await deleteIncomeUseCase(store, user.id, context.req.param("id") ?? "", key);
      return {};
    });
  }

  async function putRecurrentIncome(context: Context) {
    return runCommand(context, async (user, body, key) => {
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
    return runCommand(context, async (user, _body, key) => {
      await clearRecurrentUseCase(
        store,
        user.id,
        monthInTimezone(now(), user.timezone),
        key,
      );
      return {};
    });
  }

  async function runCommand(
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
        return commandFailure(context, error);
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
  return categorizedTransactionFields(body);
}

function investmentFields(body: Record<string, unknown>): {
  categoryId: string;
  amount: number;
  date: string;
  description: string;
} {
  return categorizedTransactionFields(body);
}

function categorizedTransactionFields(body: Record<string, unknown>): {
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

function commandFailure(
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

function monthFromQuery(context: { req: { query: (key: string) => string | undefined } }): Month | undefined {
  return parseMonth(context.req.query("year"), context.req.query("month"));
}

function monthFromPath(context: {
  req: { param: (key: string) => string | undefined };
}): Month | undefined {
  return parseMonth(context.req.param("year"), context.req.param("month"));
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
