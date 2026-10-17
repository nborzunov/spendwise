import type {
  Expense,
  ExpenseCategory,
  Feature,
  Income,
  Investment,
  InvestmentCategory,
  Month,
  MonthLimit,
  MonthSummary,
  MonthTarget,
  RecurrentIncome,
} from "@finance-tracker/domain";
import { categoriesInMonth } from "@finance-tracker/domain";

/** Bot-local Month composition. Not an API contract and not in domain. */
export type MonthView = {
  month: Month;
  categories: ExpenseCategory[];
  investmentCategories: InvestmentCategory[];
  archivedCategories: ExpenseCategory[];
  archivedInvestmentCategories: InvestmentCategory[];
  expenses: Expense[];
  investments: Investment[];
  incomes: Income[];
  recurrentIncome: RecurrentIncome | null;
  opening: number;
  remainder: number;
  closing: number;
  canSetOpening: boolean;
  openingSet: boolean;
  limits: MonthLimit[];
  targets: MonthTarget[];
  features: Feature[];
};

export function composeMonthView(parts: {
  summary: MonthSummary;
  expenseCategories: ExpenseCategory[];
  investmentCategories: InvestmentCategory[];
  expenses: Expense[];
  investments: Investment[];
  incomes: Income[];
  recurrentIncome: RecurrentIncome | null;
  features: Feature[];
}): MonthView {
  const categories = categoriesInMonth(parts.expenseCategories, parts.expenses);
  const investmentCategories = categoriesInMonth(
    parts.investmentCategories,
    parts.investments,
  );
  return {
    month: parts.summary.month,
    categories,
    investmentCategories,
    archivedCategories: parts.expenseCategories.filter((category) => category.archived),
    archivedInvestmentCategories: parts.investmentCategories.filter(
      (category) => category.archived,
    ),
    expenses: parts.expenses,
    investments: parts.investments,
    incomes: parts.incomes,
    recurrentIncome: parts.recurrentIncome,
    opening: parts.summary.opening,
    remainder: parts.summary.remainder,
    closing: parts.summary.closing,
    canSetOpening: parts.summary.canSetOpening,
    openingSet: parts.summary.openingSet,
    limits: parts.summary.limits,
    targets: parts.summary.targets,
    features: parts.features,
  };
}
