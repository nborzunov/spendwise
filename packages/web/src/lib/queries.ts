import type { Month } from "@finance-tracker/domain";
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
import type { MonthView } from "./month-view";
import { queryKeys } from "./query-keys";

/** Split a composed bootstrap view into entity/summary query keys (no month-view key). */
export function seedEntityCaches(queryClient: QueryClient, view: MonthView): void {
  const month = view.month;
  queryClient.setQueryData(queryKeys.summary(month), {
    month: view.month,
    opening: view.opening,
    remainder: view.remainder,
    closing: view.closing,
    canSetOpening: view.canSetOpening,
    openingSet: view.openingSet,
    limits: view.limits,
    targets: view.targets,
  });
  queryClient.setQueryData(queryKeys.expenseCategories(), [
    ...view.categories,
    ...view.archivedCategories.filter(
      (category) => !view.categories.some((entry) => entry.id === category.id),
    ),
  ]);
  queryClient.setQueryData(queryKeys.investmentCategories(), [
    ...view.investmentCategories,
    ...view.archivedInvestmentCategories.filter(
      (category) => !view.investmentCategories.some((entry) => entry.id === category.id),
    ),
  ]);
  queryClient.setQueryData(queryKeys.expenses(month), view.expenses);
  queryClient.setQueryData(queryKeys.investments(month), view.investments);
  queryClient.setQueryData(queryKeys.incomes(month), view.incomes);
  queryClient.setQueryData(queryKeys.features(), view.features);
  queryClient.setQueryData(queryKeys.recurrentIncome(), view.recurrentIncome);
}

export function summaryQueryOptions(month: Month) {
  return {
    queryKey: queryKeys.summary(month),
    queryFn: () => fetchSummary(month),
  };
}

export function expenseCategoriesQueryOptions() {
  return {
    queryKey: queryKeys.expenseCategories(),
    queryFn: () => fetchExpenseCategories(),
  };
}

export function investmentCategoriesQueryOptions() {
  return {
    queryKey: queryKeys.investmentCategories(),
    queryFn: () => fetchInvestmentCategories(),
  };
}

export function expensesQueryOptions(month: Month, categoryId?: string) {
  return {
    queryKey: queryKeys.expenses(month, categoryId),
    queryFn: () => fetchExpenses(month, categoryId),
  };
}

export function investmentsQueryOptions(month: Month, categoryId?: string) {
  return {
    queryKey: queryKeys.investments(month, categoryId),
    queryFn: () => fetchInvestments(month, categoryId),
  };
}

export function incomesQueryOptions(month: Month) {
  return {
    queryKey: queryKeys.incomes(month),
    queryFn: () => fetchIncomes(month),
  };
}

export function featuresQueryOptions() {
  return {
    queryKey: queryKeys.features(),
    queryFn: () => fetchFeatures(),
  };
}

export function recurrentIncomeQueryOptions() {
  return {
    queryKey: queryKeys.recurrentIncome(),
    queryFn: () => fetchRecurrentIncome(),
  };
}
