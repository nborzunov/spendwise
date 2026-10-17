import type { Books } from "./books.ts";
import { canSetOpening, closing, monthRemainder, openingCash } from "./cash.ts";
import {
  categoriesInMonth,
  type ExpenseCategory,
  type InvestmentCategory,
} from "./categories.ts";
import type { Expense } from "./expenses.ts";
import { type Feature, featureCatalog, featureOn } from "./features.ts";
import {
  type Income,
  openRecurrent,
  priorScheduledIncome,
  type RecurrentIncome,
  scheduledIncome,
} from "./income.ts";
import type { Investment } from "./investments.ts";
import {
  limitRows,
  type MonthLimit,
  type MonthTarget,
  rememberLimits,
  rememberTargets,
  targetRows,
} from "./limits.ts";
import { beforeMonth, inMonth, type Month, monthInTimezone } from "./month.ts";

/** Cash and Limit/Target rows for a Month. Materialised only when opening via summary. */
export type MonthSummary = {
  month: Month;
  opening: number;
  remainder: number;
  closing: number;
  canSetOpening: boolean;
  openingSet: boolean;
  limits: MonthLimit[];
  targets: MonthTarget[];
};

/** Month composition from books (viewMonth) or entity+summary parts (composeMonthView). Not an API snapshot. */
export type ComposedMonth = {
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

export function monthSummaryOf(composed: ComposedMonth): MonthSummary {
  return {
    month: composed.month,
    opening: composed.opening,
    remainder: composed.remainder,
    closing: composed.closing,
    canSetOpening: composed.canSetOpening,
    openingSet: composed.openingSet,
    limits: composed.limits,
    targets: composed.targets,
  };
}

/** Assemble a Month from entity GETs + summary. Clients fetch; domain only shapes. */
export function composeMonthView(parts: {
  summary: MonthSummary;
  expenseCategories: ExpenseCategory[];
  investmentCategories: InvestmentCategory[];
  expenses: Expense[];
  investments: Investment[];
  incomes: Income[];
  recurrentIncome: RecurrentIncome | null;
  features: Feature[];
}): ComposedMonth {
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

export function viewMonth(
  books: Books,
  timezone: string,
  at: Date,
  month?: Month,
): { books: Books; snapshot: ComposedMonth } {
  const current = monthInTimezone(at, timezone);
  const viewed = month ?? current;
  const disabled = new Set(books.disabledFeatures);
  const limitsOn = featureOn(disabled, "limits");
  const incomeOn = featureOn(disabled, "income");
  const investmentsOn = featureOn(disabled, "investments");
  const cashOn = featureOn(disabled, "cash");
  const recurrentOn = featureOn(disabled, "recurrentIncome");
  const applyRecurrent = incomeOn && recurrentOn;

  const expenses = books.expenses.filter((expense) =>
    inMonth(expense.date, viewed),
  );
  const investments = investmentsOn
    ? books.investments.filter((investment) => inMonth(investment.date, viewed))
    : [];
  const scheduled = applyRecurrent
    ? scheduledIncome(books.recurrent, viewed)
    : [];
  const incomes = incomeOn
    ? [
        ...scheduled,
        ...books.incomes.filter((income) => inMonth(income.date, viewed)),
      ]
    : [];

  const categories = categoriesInMonth(books.categories, expenses);
  const investmentCategories = investmentsOn
    ? categoriesInMonth(books.investmentCategories, investments)
    : [];

  const limits = limitsOn
    ? rememberLimits(books.limits, viewed, categories)
    : books.limits;
  const targets = rememberTargets(books.targets, viewed, investmentCategories);

  const priorIncomes = [
    ...(applyRecurrent ? priorScheduledIncome(books.recurrent, viewed) : []),
    ...books.incomes.filter((income) => beforeMonth(income.date, viewed)),
  ];
  const priorExpenses = books.expenses.filter((expense) =>
    beforeMonth(expense.date, viewed),
  );
  const priorInvestments = books.investments.filter((investment) =>
    beforeMonth(investment.date, viewed),
  );
  const priorToCurrent = [
    ...(applyRecurrent ? priorScheduledIncome(books.recurrent, current) : []),
    ...books.incomes.filter((income) => beforeMonth(income.date, current)),
    ...books.expenses.filter((expense) => beforeMonth(expense.date, current)),
    ...books.investments.filter((investment) =>
      beforeMonth(investment.date, current),
    ),
  ];

  const opening = openingCash(
    books.opening,
    incomeOn ? priorIncomes : [],
    priorExpenses,
    investmentsOn ? priorInvestments : [],
  );
  const remainder = monthRemainder(incomes, expenses, investments);

  return {
    books: { ...books, limits, targets },
    snapshot: {
      month: viewed,
      categories,
      investmentCategories,
      archivedCategories: books.categories.filter(
        (category) => category.archived,
      ),
      archivedInvestmentCategories: investmentsOn
        ? books.investmentCategories.filter((category) => category.archived)
        : [],
      expenses,
      investments,
      incomes,
      recurrentIncome: recurrentOn ? openRecurrent(books.recurrent) : null,
      opening,
      remainder,
      closing: closing(opening, remainder),
      canSetOpening: canSetOpening(cashOn, priorToCurrent.length),
      openingSet: books.opening !== undefined,
      limits: limitsOn ? limitRows(categories, limits, viewed, expenses) : [],
      targets: targetRows(investmentCategories, targets, viewed, investments),
      features: featureCatalog(disabled),
    },
  };
}
