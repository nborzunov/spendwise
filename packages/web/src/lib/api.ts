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
} from "@finance-tracker/domain";
import { monthInTimezone } from "@finance-tracker/domain";
import { composeMonthView, type MonthView } from "./month-view";

type MutationResult = { ok: true; body?: unknown } | { ok: false; error: string };

export type MutationRequest = {
  method: string;
  body?: Record<string, unknown>;
};

const UNREACHABLE = "Could not reach the tracker.";
const FALLBACK_ERROR = "Could not save.";

export async function requestSignOut(): Promise<boolean> {
  const response = await fetch("/auth/sign-out", {
    method: "POST",
    credentials: "include",
  }).catch(() => null);
  return response?.ok === true;
}

async function getJson<T>(path: string): Promise<T | undefined> {
  const response = await fetch(path, { credentials: "include" }).catch(() => null);
  if (!response?.ok) {
    return undefined;
  }
  return (await response.json()) as T;
}

export function monthQuery(month: Month): string {
  return `year=${month.year}&month=${month.month}`;
}

export async function fetchSummary(month: Month): Promise<MonthSummary | undefined> {
  return getJson<MonthSummary>(`/months/${month.year}/${month.month}/summary`);
}

export async function fetchExpenseCategories(): Promise<ExpenseCategory[] | undefined> {
  const body = await getJson<{ categories: ExpenseCategory[] }>("/expense-categories");
  return body?.categories;
}

export async function fetchInvestmentCategories(): Promise<InvestmentCategory[] | undefined> {
  const body = await getJson<{ categories: InvestmentCategory[] }>("/investment-categories");
  return body?.categories;
}

export async function fetchExpenses(
  month: Month,
  categoryId?: string,
): Promise<Expense[] | undefined> {
  const filter = categoryId ? `&categoryId=${encodeURIComponent(categoryId)}` : "";
  const body = await getJson<{ expenses: Expense[] }>(
    `/expenses?${monthQuery(month)}${filter}`,
  );
  return body?.expenses;
}

export async function fetchInvestments(
  month: Month,
  categoryId?: string,
): Promise<Investment[] | undefined> {
  const filter = categoryId ? `&categoryId=${encodeURIComponent(categoryId)}` : "";
  const body = await getJson<{ investments: Investment[] }>(
    `/investments?${monthQuery(month)}${filter}`,
  );
  return body?.investments;
}

export async function fetchIncomes(month: Month): Promise<Income[] | undefined> {
  const body = await getJson<{ incomes: Income[] }>(`/incomes?${monthQuery(month)}`);
  return body?.incomes;
}

export async function fetchFeatures(): Promise<Feature[] | undefined> {
  const body = await getJson<{ features: Feature[] }>("/features");
  return body?.features;
}

export async function fetchRecurrentIncome(): Promise<RecurrentIncome | null | undefined> {
  const body = await getJson<{ recurrentIncome: RecurrentIncome | null }>("/recurrent-income");
  return body?.recurrentIncome;
}

/** Loads entity GETs + summary and composes a client-local Month view. */
export async function loadMonthView(
  month?: Month,
  timezone = Intl.DateTimeFormat().resolvedOptions().timeZone,
): Promise<MonthView | undefined> {
  const viewed = month ?? monthInTimezone(new Date(), timezone);
  const [
    summary,
    expenseCategories,
    investmentCategories,
    expenses,
    investments,
    incomes,
    features,
    recurrentIncome,
  ] = await Promise.all([
    fetchSummary(viewed),
    fetchExpenseCategories(),
    fetchInvestmentCategories(),
    fetchExpenses(viewed),
    fetchInvestments(viewed),
    fetchIncomes(viewed),
    fetchFeatures(),
    fetchRecurrentIncome(),
  ]);
  if (
    !summary ||
    !expenseCategories ||
    !investmentCategories ||
    !expenses ||
    !investments ||
    !incomes ||
    !features ||
    recurrentIncome === undefined
  ) {
    return undefined;
  }
  return composeMonthView({
    summary,
    expenseCategories,
    investmentCategories,
    expenses,
    investments,
    incomes,
    recurrentIncome,
    features,
  });
}

export async function sendMutation(
  url: string,
  request: MutationRequest,
): Promise<MutationResult> {
  const response = await fetch(url, {
    method: request.method,
    credentials: "include",
    headers: request.body ? { "content-type": "application/json" } : undefined,
    body: request.body ? JSON.stringify(request.body) : undefined,
  }).catch(() => null);
  if (!response) {
    return { ok: false, error: UNREACHABLE };
  }
  if (!response.ok) {
    const payload = (await response.json().catch(() => ({}))) as { error?: string };
    return { ok: false, error: payload.error ?? FALLBACK_ERROR };
  }
  const body = await response.json().catch(() => ({}));
  return { ok: true, body };
}
