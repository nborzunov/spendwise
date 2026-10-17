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
import { inMonth } from "@finance-tracker/domain";
import type { QueryClient } from "@tanstack/svelte-query";
import {
  fetchExpenseCategories,
  fetchExpenses,
  fetchFeatures,
  fetchIncomes,
  fetchInvestmentCategories,
  fetchInvestments,
  fetchRecurrentIncome,
  fetchSummary,
} from "./api";
import { composeMonthView, type MonthView } from "./month-view";
import { queryKeys } from "./query-keys";

type MutationBody = Record<string, unknown> | undefined;

function upsertById<T extends { id: string }>(rows: T[] | undefined, row: T): T[] {
  const list = rows ?? [];
  const index = list.findIndex((entry) => entry.id === row.id);
  if (index < 0) {
    return [...list, row];
  }
  const next = list.slice();
  next[index] = row;
  return next;
}

function removeById<T extends { id: string }>(rows: T[] | undefined, id: string): T[] {
  return (rows ?? []).filter((entry) => entry.id !== id);
}

/** Apply a mutation response body to entity query caches. Summary is refetched separately. */
export function patchMutationIntoCache(
  queryClient: QueryClient,
  month: Month,
  body: MutationBody,
): void {
  if (!body) {
    return;
  }
  if (body.expense && typeof body.expense === "object") {
    const expense = body.expense as Expense;
    if (inMonth(expense.date, month)) {
      queryClient.setQueryData(queryKeys.expenses(month), (prev: Expense[] | undefined) =>
        upsertById(prev, expense),
      );
      queryClient.setQueryData(
        queryKeys.expenses(month, expense.categoryId),
        (prev: Expense[] | undefined) => upsertById(prev, expense),
      );
    } else {
      queryClient.setQueryData(queryKeys.expenses(month), (prev: Expense[] | undefined) =>
        removeById(prev, expense.id),
      );
      queryClient.setQueryData(
        queryKeys.expenses(month, expense.categoryId),
        (prev: Expense[] | undefined) => removeById(prev, expense.id),
      );
    }
  }
  if (body.investment && typeof body.investment === "object") {
    const investment = body.investment as Investment;
    if (inMonth(investment.date, month)) {
      queryClient.setQueryData(queryKeys.investments(month), (prev: Investment[] | undefined) =>
        upsertById(prev, investment),
      );
      queryClient.setQueryData(
        queryKeys.investments(month, investment.categoryId),
        (prev: Investment[] | undefined) => upsertById(prev, investment),
      );
    } else {
      queryClient.setQueryData(queryKeys.investments(month), (prev: Investment[] | undefined) =>
        removeById(prev, investment.id),
      );
      queryClient.setQueryData(
        queryKeys.investments(month, investment.categoryId),
        (prev: Investment[] | undefined) => removeById(prev, investment.id),
      );
    }
  }
  if (body.income && typeof body.income === "object") {
    const income = body.income as Partial<Income> & RecurrentIncome;
    // PUT /recurrent-income returns { income: RecurrentIncome } (amount + description).
    // One-off Income writes include id + date; only those update the incomes list.
    if (typeof income.id === "string" && typeof income.date === "string") {
      if (inMonth(income.date, month)) {
        queryClient.setQueryData(queryKeys.incomes(month), (prev: Income[] | undefined) =>
          upsertById(prev, income as Income),
        );
      } else {
        queryClient.setQueryData(queryKeys.incomes(month), (prev: Income[] | undefined) =>
          removeById(prev, income.id as string),
        );
      }
    } else if (typeof income.amount === "number" && typeof income.description === "string") {
      queryClient.setQueryData(queryKeys.recurrentIncome(), {
        amount: income.amount,
        description: income.description,
      });
    }
  }
  if (body.category && typeof body.category === "object") {
    const category = body.category as ExpenseCategory | InvestmentCategory;
    if ("defaultLimit" in category) {
      queryClient.setQueryData(
        queryKeys.expenseCategories(),
        (prev: ExpenseCategory[] | undefined) => upsertById(prev, category as ExpenseCategory),
      );
    } else {
      queryClient.setQueryData(
        queryKeys.investmentCategories(),
        (prev: InvestmentCategory[] | undefined) =>
          upsertById(prev, category as InvestmentCategory),
      );
    }
  }
  if ("recurrentIncome" in body) {
    queryClient.setQueryData(
      queryKeys.recurrentIncome(),
      body.recurrentIncome as RecurrentIncome | null,
    );
  }
}

export function removeTransactionFromCache(
  queryClient: QueryClient,
  month: Month,
  kind: "expense" | "investment" | "income",
  id: string,
  categoryId?: string,
): void {
  if (kind === "expense") {
    queryClient.setQueryData(queryKeys.expenses(month), (prev: Expense[] | undefined) =>
      removeById(prev, id),
    );
    if (categoryId) {
      queryClient.setQueryData(
        queryKeys.expenses(month, categoryId),
        (prev: Expense[] | undefined) => removeById(prev, id),
      );
    }
    return;
  }
  if (kind === "investment") {
    queryClient.setQueryData(queryKeys.investments(month), (prev: Investment[] | undefined) =>
      removeById(prev, id),
    );
    if (categoryId) {
      queryClient.setQueryData(
        queryKeys.investments(month, categoryId),
        (prev: Investment[] | undefined) => removeById(prev, id),
      );
    }
    return;
  }
  queryClient.setQueryData(queryKeys.incomes(month), (prev: Income[] | undefined) =>
    removeById(prev, id),
  );
}

export function viewFromQueryCache(
  queryClient: QueryClient,
  month: Month,
): MonthView | undefined {
  const summary = queryClient.getQueryData<MonthSummary>(queryKeys.summary(month));
  const expenseCategories = queryClient.getQueryData<ExpenseCategory[]>(
    queryKeys.expenseCategories(),
  );
  const investmentCategories = queryClient.getQueryData<InvestmentCategory[]>(
    queryKeys.investmentCategories(),
  );
  const expenses = queryClient.getQueryData<Expense[]>(queryKeys.expenses(month));
  const investments = queryClient.getQueryData<Investment[]>(queryKeys.investments(month));
  const incomes = queryClient.getQueryData<Income[]>(queryKeys.incomes(month));
  const features = queryClient.getQueryData<Feature[]>(queryKeys.features());
  const recurrentIncome = queryClient.getQueryData<RecurrentIncome | null>(
    queryKeys.recurrentIncome(),
  );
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

/** Pull summary (Month math) and optional lists from the API into the query cache. */
export async function refetchAfterMutation(
  queryClient: QueryClient,
  month: Month,
  options?: { categories?: boolean; allTransactions?: boolean },
): Promise<void> {
  // Features gate every screen; always refresh them (PATCH /features returns no body).
  const [summary, features] = await Promise.all([fetchSummary(month), fetchFeatures()]);
  if (summary) {
    queryClient.setQueryData(queryKeys.summary(month), summary);
  }
  if (features) {
    queryClient.setQueryData(queryKeys.features(), features);
  }
  if (options?.categories) {
    const [expenseCategories, investmentCategories] = await Promise.all([
      fetchExpenseCategories(),
      fetchInvestmentCategories(),
    ]);
    if (expenseCategories) {
      queryClient.setQueryData(queryKeys.expenseCategories(), expenseCategories);
    }
    if (investmentCategories) {
      queryClient.setQueryData(queryKeys.investmentCategories(), investmentCategories);
    }
  }
  if (options?.allTransactions) {
    const [expenses, investments, incomes, recurrentIncome] = await Promise.all([
      fetchExpenses(month),
      fetchInvestments(month),
      fetchIncomes(month),
      fetchRecurrentIncome(),
    ]);
    if (expenses) {
      queryClient.setQueryData(queryKeys.expenses(month), expenses);
    }
    if (investments) {
      queryClient.setQueryData(queryKeys.investments(month), investments);
    }
    if (incomes) {
      queryClient.setQueryData(queryKeys.incomes(month), incomes);
    }
    if (recurrentIncome !== undefined) {
      queryClient.setQueryData(queryKeys.recurrentIncome(), recurrentIncome);
    }
  }
}
