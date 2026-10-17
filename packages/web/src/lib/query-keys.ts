import type { Month } from "@finance-tracker/domain";

export const queryKeys = {
  summary: (month: Month) => ["summary", month.year, month.month] as const,
  expenseCategories: () => ["expense-categories"] as const,
  investmentCategories: () => ["investment-categories"] as const,
  expenses: (month: Month, categoryId?: string) =>
    categoryId
      ? (["expenses", month.year, month.month, categoryId] as const)
      : (["expenses", month.year, month.month] as const),
  investments: (month: Month, categoryId?: string) =>
    categoryId
      ? (["investments", month.year, month.month, categoryId] as const)
      : (["investments", month.year, month.month] as const),
  incomes: (month: Month) => ["incomes", month.year, month.month] as const,
  features: () => ["features"] as const,
  recurrentIncome: () => ["recurrent-income"] as const,
  monthView: (month: Month) => ["month-view", month.year, month.month] as const,
};
