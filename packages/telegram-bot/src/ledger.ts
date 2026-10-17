import type {
  Expense,
  ExpenseCategory,
  Feature,
  Income,
  Investment,
  InvestmentCategory,
  Month,
  MonthSummary,
  RecurrentIncome,
  User,
} from "@finance-tracker/domain";
import { monthInTimezone } from "@finance-tracker/domain";
import { composeMonthView, type MonthView } from "./month-view.ts";

type LedgerResult = { ok: true; snapshot: MonthView } | { ok: false; error: string };

export type LedgerClient = {
  me(telegramUserId: string): Promise<User | undefined>;
  ledger(telegramUserId: string, month?: Month): Promise<MonthView | undefined>;
  send(
    telegramUserId: string,
    path: string,
    method: string,
    body?: Record<string, unknown>,
    idempotencyKey?: string,
  ): Promise<LedgerResult>;
};

export function createLedgerClient(options: {
  baseUrl: string;
  credential: string;
  fetchImpl?: typeof fetch;
  now?: () => Date;
}): LedgerClient {
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? (() => new Date());

  async function request(telegramUserId: string, path: string, init?: RequestInit): Promise<Response> {
    const headers = new Headers(init?.headers);
    headers.set("authorization", `Bearer ${options.credential}`);
    headers.set("x-telegram-user-id", telegramUserId);
    if (init?.body) {
      headers.set("content-type", "application/json");
    }
    return await fetchImpl(new URL(path, options.baseUrl), { ...init, headers });
  }

  async function json<T>(telegramUserId: string, path: string): Promise<T | undefined> {
    const response = await request(telegramUserId, path);
    if (!response.ok) {
      return undefined;
    }
    return (await response.json()) as T;
  }

  return {
    async me(telegramUserId) {
      const body = await json<{ user: User }>(telegramUserId, "/me");
      return body?.user;
    },
    async ledger(telegramUserId, month) {
      const user = await this.me(telegramUserId);
      if (!user) {
        return undefined;
      }
      const viewed = month ?? monthInTimezone(now(), user.timezone);
      const query = `year=${viewed.year}&month=${viewed.month}`;
      const [
        summary,
        expenseCategories,
        investmentCategories,
        expenses,
        investments,
        incomes,
        features,
        recurrent,
      ] = await Promise.all([
        json<MonthSummary>(telegramUserId, `/months/${viewed.year}/${viewed.month}/summary`),
        json<{ categories: ExpenseCategory[] }>(telegramUserId, "/expense-categories"),
        json<{ categories: InvestmentCategory[] }>(telegramUserId, "/investment-categories"),
        json<{ expenses: Expense[] }>(telegramUserId, `/expenses?${query}`),
        json<{ investments: Investment[] }>(telegramUserId, `/investments?${query}`),
        json<{ incomes: Income[] }>(telegramUserId, `/incomes?${query}`),
        json<{ features: Feature[] }>(telegramUserId, "/features"),
        json<{ recurrentIncome: RecurrentIncome | null }>(telegramUserId, "/recurrent-income"),
      ]);
      if (
        !summary ||
        !expenseCategories ||
        !investmentCategories ||
        !expenses ||
        !investments ||
        !incomes ||
        !features ||
        !recurrent
      ) {
        return undefined;
      }
      return composeMonthView({
        summary,
        expenseCategories: expenseCategories.categories,
        investmentCategories: investmentCategories.categories,
        expenses: expenses.expenses,
        investments: investments.investments,
        incomes: incomes.incomes,
        recurrentIncome: recurrent.recurrentIncome,
        features: features.features,
      });
    },
    async send(telegramUserId, path, method, body, idempotencyKey) {
      const response = await request(telegramUserId, path, {
        method,
        body: body ? JSON.stringify(body) : undefined,
        headers: idempotencyKey ? { "idempotency-key": idempotencyKey } : undefined,
      });
      const payload = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        return { ok: false, error: payload.error ?? "Could not save." };
      }
      // Commands return the changed row; the Month is reloaded so the bot shows saved books.
      const snapshot = await this.ledger(telegramUserId);
      if (!snapshot) {
        return { ok: false, error: "Could not save." };
      }
      return { ok: true, snapshot };
    },
  };
}
