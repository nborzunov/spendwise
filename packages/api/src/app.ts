import { Hono } from "jsr:@hono/hono";
import type { Context } from "jsr:@hono/hono";
import { cors } from "jsr:@hono/hono/cors";
import { deleteCookie, getCookie, setCookie } from "jsr:@hono/hono/cookie";
import {
  createLedger,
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
  UnknownIncomeError,
  UnknownInvestmentCategoryError,
  UnknownInvestmentError,
  UnknownFeatureError,
} from "@finance-tracker/domain";
import type { Month, User } from "@finance-tracker/domain";
import {
  createAuth,
  InvalidCodeError,
  InvalidEmailError,
  SESSION_MAX_AGE_SECONDS,
} from "./auth.ts";
import type { Mailer, MemoryMailer } from "./mailer.ts";
import { copyOperatorBooks, type OperatorBooks } from "./operator-books.ts";
import { memoryStore, type BooksStore } from "./books-store.ts";
import { bearerMatches, InvalidTelegramError, telegramUserIdFromInitData } from "./telegram-auth.ts";

const SESSION_COOKIE = "session";
const DEV_SESSION_SECRET = "dev-insecure-session-secret";

export type AppOptions = {
  mailer?: Mailer;
  now?: () => Date;
  secureCookie?: boolean;
  corsOrigin?: string;
  sessionSecret?: string;
  testInbox?: MemoryMailer;
  operator?: { email: string; books: OperatorBooks };
  store?: BooksStore;
  botToken?: string;
  botCredential?: string;
};

export function createApp(options: AppOptions = {}): Hono {
  const store = options.store ?? memoryStore();
  const auth = createAuth({
    mailer: options.mailer ?? { async sendSignInCode() {} },
    now: options.now,
    sessionSecret: options.sessionSecret ?? DEV_SESSION_SECRET,
    store,
  });
  const ledger = createLedger({ now: options.now });
  const operatorEmail = options.operator?.email.trim().toLowerCase();
  const copied = new Set<string>();
  const loaded = new Set<string>();
  const app = new Hono();

  if (options.corsOrigin) {
    app.use(
      "*",
      cors({
        origin: options.corsOrigin,
        credentials: true,
      }),
    );
  }

  app.get("/health", (context) => context.json({ ok: true }));

  if (options.testInbox) {
    app.get("/__test__/inbox", (context) => {
      const email = context.req.query("email") ?? "";
      const code = options.testInbox?.lastCode(email);
      if (!code) {
        return context.json({ error: "empty" }, 404);
      }
      return context.json({ code });
    });
  }

  app.post("/auth/email/request", async (context) => {
    try {
      const sent = await auth.requestCode(stringField(await readBody(context), "email"));
      return context.json({ ok: true, sent });
    } catch (error) {
      return authFailure(context, error);
    }
  });

  app.post("/auth/email/verify", async (context) => {
    const body = await readBody(context);
    try {
      const { user, token } = await auth.verifyCode(
        stringField(body, "email"),
        stringField(body, "code"),
        stringField(body, "timezone") || undefined,
      );
      setCookie(context, SESSION_COOKIE, token, sessionCookieOptions());
      return context.json({ user });
    } catch (error) {
      return authFailure(context, error);
    }
  });

  app.post("/auth/sign-out", (context) => {
    clearSession(context);
    return context.json({ ok: true });
  });

  app.post("/telegram/link", async (context) => {
    const token = getCookie(context, SESSION_COOKIE);
    const user = token ? auth.userForSession(token) : undefined;
    if (!user || !options.botToken) {
      return context.json({ error: user ? "invalid telegram payload" : "signed out" }, 401);
    }
    const body = await readBody(context);
    try {
      const telegramUserId = telegramUserIdFromInitData(
        stringField(body, "initData"),
        options.botToken,
        (options.now ?? (() => new Date()))().getTime(),
      );
      await store.saveUser(user);
      await store.linkTelegram(telegramUserId, user.id);
      return context.json({ ok: true });
    } catch (error) {
      if (error instanceof InvalidTelegramError) {
        return context.json({ error: "invalid telegram payload" }, 401);
      }
      throw error;
    }
  });

  app.get("/me", async (context) => {
    const user = await sessionUser(context);
    if (!user) {
      return context.json({ error: "signed out" }, 401);
    }
    return context.json({ user });
  });

  app.get("/ledger", async (context) => {
    const user = await sessionUser(context);
    if (!user) {
      return context.json({ error: "signed out" }, 401);
    }
    return context.json(ledger.snapshot(user, monthFromQuery(context)));
  });

  app.post("/expense-categories", (context) =>
    mutateLedger(context, (user, body) => {
      ledger.createExpenseCategory(user, categoryFields(body));
    }),
  );

  app.patch("/expense-categories/:id", (context) =>
    mutateLedger(context, (user, body) => {
      ledger.editExpenseCategory(user, context.req.param("id"), categoryFields(body));
    }),
  );

  app.post("/investment-categories", (context) =>
    mutateLedger(context, (user, body) => {
      ledger.createInvestmentCategory(user, investmentCategoryFields(body));
    }),
  );

  app.patch("/investment-categories/:id", (context) =>
    mutateLedger(context, (user, body) => {
      ledger.editInvestmentCategory(user, context.req.param("id"), investmentCategoryFields(body));
    }),
  );

  app.put("/category-order", (context) =>
    mutateLedger(context, (user, body) => {
      ledger.reorderCategories(user, requireCategoryKind(body.kind), stringListField(body, "ids"));
    }),
  );

  app.patch("/categories/:id/kind", (context) =>
    mutateLedger(context, (user, body) => {
      ledger.changeCategoryKind(user, context.req.param("id"), requireCategoryKind(body.kind));
    }),
  );

  app.patch("/categories/:id/archived", (context) =>
    mutateLedger(context, (user, body) => {
      ledger.setCategoryArchived(user, context.req.param("id"), body.archived === true);
    }),
  );

  app.patch("/month-limits/:categoryId", (context) =>
    mutateLedger(context, (user, body) => {
      ledger.setMonthLimit(
        user,
        context.req.param("categoryId"),
        numberField(body, "limit"),
        monthFromBody(body),
      );
    }),
  );

  app.patch("/month-targets/:categoryId", (context) =>
    mutateLedger(context, (user, body) => {
      ledger.setMonthTarget(
        user,
        context.req.param("categoryId"),
        numberField(body, "target"),
        monthFromBody(body),
      );
    }),
  );

  app.put("/opening", (context) =>
    mutateLedger(context, (user, body) => {
      ledger.setOpening(user, numberField(body, "opening"));
    }),
  );

  app.patch("/features/:id", (context) =>
    mutateLedger(context, (user, body) => {
      ledger.setFeature(user, context.req.param("id"), body.enabled !== false);
    }),
  );

  app.post("/expenses", (context) =>
    mutateLedger(context, (user, body) => {
      ledger.addExpense(user, expenseFields(body));
    }),
  );

  app.patch("/expenses/:id", (context) =>
    mutateLedger(context, (user, body) => {
      ledger.editExpense(user, context.req.param("id"), expenseFields(body));
    }),
  );

  app.delete("/expenses/:id", (context) =>
    mutateLedger(context, (user) => {
      ledger.deleteExpense(user, context.req.param("id"));
    }),
  );

  app.post("/investments", (context) =>
    mutateLedger(context, (user, body) => {
      ledger.addInvestment(user, investmentFields(body));
    }),
  );

  app.patch("/investments/:id", (context) =>
    mutateLedger(context, (user, body) => {
      ledger.editInvestment(user, context.req.param("id"), investmentFields(body));
    }),
  );

  app.delete("/investments/:id", (context) =>
    mutateLedger(context, (user) => {
      ledger.deleteInvestment(user, context.req.param("id"));
    }),
  );

  app.post("/incomes", (context) =>
    mutateLedger(context, (user, body) => {
      ledger.addIncome(user, incomeFields(body));
    }),
  );

  app.patch("/incomes/:id", (context) =>
    mutateLedger(context, (user, body) => {
      ledger.editIncome(user, context.req.param("id"), incomeFields(body));
    }),
  );

  app.delete("/incomes/:id", (context) =>
    mutateLedger(context, (user) => {
      ledger.deleteIncome(user, context.req.param("id"));
    }),
  );

  app.put("/recurrent-income", (context) =>
    mutateLedger(context, (user, body) => {
      ledger.setRecurrentIncome(user, {
        amount: numberField(body, "amount"),
        description: stringField(body, "description"),
      });
    }),
  );

  app.delete("/recurrent-income", (context) =>
    mutateLedger(context, (user) => {
      ledger.clearRecurrentIncome(user);
    }),
  );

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

  async function sessionUser(context: Context): Promise<User | undefined> {
    const token = getCookie(context, SESSION_COOKIE);
    const fromSession = token ? auth.userForSession(token) : undefined;
    const user = fromSession ?? (await userForBot(context));
    if (!user) {
      return undefined;
    }
    await store.saveUser(user);
    await ensureBooks(user);
    if (operatorEmail && user.email === operatorEmail && !copied.has(user.id)) {
      const books = ledger.exportBooks(user);
      if (books.categories.length === 0 && books.investmentCategories.length === 0) {
        copyOperatorBooks(ledger, user, options.operator?.books ?? {});
      }
      copied.add(user.id);
      await store.saveBooks(user.id, ledger.exportBooks(user));
    }
    return user;
  }

  async function userForBot(context: Context): Promise<User | undefined> {
    if (!options.botCredential || !bearerMatches(context.req.header("authorization"), options.botCredential)) {
      return undefined;
    }
    const telegramUserId = context.req.header("x-telegram-user-id")?.trim() ?? "";
    if (!telegramUserId) {
      return undefined;
    }
    const userId = await store.userIdForTelegram(telegramUserId);
    if (!userId) {
      return undefined;
    }
    return store.loadUserById(userId);
  }

  async function ensureBooks(user: User): Promise<void> {
    if (loaded.has(user.id)) {
      return;
    }
    const stored = await store.loadBooks(user.id);
    if (stored) {
      ledger.importBooks(user, stored);
    }
    loaded.add(user.id);
  }

  function sessionCookieOptions() {
    return {
      httpOnly: true,
      path: "/",
      sameSite: "Lax" as const,
      secure: options.secureCookie ?? false,
      maxAge: SESSION_MAX_AGE_SECONDS,
    };
  }

  function clearSession(context: Context): void {
    const { maxAge: _maxAge, ...kept } = sessionCookieOptions();
    deleteCookie(context, SESSION_COOKIE, kept);
  }

  return app;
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

function authFailure(context: { json: (body: { error: string }, status: 400 | 401) => Response }, error: unknown) {
  if (error instanceof InvalidEmailError) {
    return context.json({ error: error.message }, 400);
  }
  if (error instanceof InvalidCodeError) {
    return context.json({ error: error.message }, 401);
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
