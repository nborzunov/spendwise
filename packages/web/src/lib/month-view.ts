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
import { categoriesInMonth, monthInTimezone } from "@finance-tracker/domain";

/** Client-local Month composition. Not an API contract. */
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

/** Placeholder until network or IndexedDB hydrate the Month. */
export function emptyMonthView(timezone: string): MonthView {
  const month = monthInTimezone(new Date(), timezone);
  return {
    month,
    categories: [],
    investmentCategories: [],
    archivedCategories: [],
    archivedInvestmentCategories: [],
    expenses: [],
    investments: [],
    incomes: [],
    recurrentIncome: null,
    opening: 0,
    remainder: 0,
    closing: 0,
    canSetOpening: false,
    openingSet: false,
    limits: [],
    targets: [],
    features: [],
  };
}
