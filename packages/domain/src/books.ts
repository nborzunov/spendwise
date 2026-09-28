import type { ExpenseCategory, InvestmentCategory } from "./categories.ts";
import type { Expense } from "./expenses.ts";
import type { FeatureId } from "./features.ts";
import type { Income, RecurrentSegment } from "./income.ts";
import type { Investment } from "./investments.ts";
import type { MonthAmount } from "./limits.ts";

export type User = {
  id: string;
  email: string;
  timezone: string;
};

export type Books = {
  categories: ExpenseCategory[];
  investmentCategories: InvestmentCategory[];
  expenses: Expense[];
  investments: Investment[];
  incomes: Income[];
  recurrent: RecurrentSegment[];
  limits: MonthAmount[];
  targets: MonthAmount[];
  opening?: number;
  disabledFeatures: FeatureId[];
};

export function emptyBooks(): Books {
  return {
    categories: [],
    investmentCategories: [],
    expenses: [],
    investments: [],
    incomes: [],
    recurrent: [],
    limits: [],
    targets: [],
    disabledFeatures: [],
  };
}

export function copyBooks(books: Books): Books {
  return acceptBooks(books);
}

export function acceptBooks(input: Books): Books {
  return {
    categories: cloneCategories(input.categories),
    investmentCategories: cloneInvestmentCategories(input.investmentCategories),
    expenses: cloneList(input.expenses),
    investments: cloneList(input.investments),
    incomes: cloneList(input.incomes),
    recurrent: cloneRecurrent(input.recurrent),
    limits: cloneAmounts(input.limits),
    targets: cloneAmounts(input.targets),
    opening: input.opening,
    disabledFeatures: [...input.disabledFeatures],
  };
}

export function nextIdAfter(books: Books): number {
  return Math.max(
    nextIdFrom(books.categories),
    nextIdFrom(books.investmentCategories),
    nextIdFrom(books.expenses),
    nextIdFrom(books.investments),
    nextIdFrom(books.incomes),
  );
}

function cloneList<T extends object>(items: readonly T[] | undefined): T[] {
  return (items ?? []).map((item) => ({ ...item }));
}

function cloneCategories(
  items: readonly ExpenseCategory[] | undefined,
): ExpenseCategory[] {
  return (items ?? []).map((item) => ({
    ...item,
    archived: item.archived === true,
  }));
}

function cloneInvestmentCategories(
  items: readonly InvestmentCategory[] | undefined,
): InvestmentCategory[] {
  return (items ?? []).map((item) => ({
    ...item,
    archived: item.archived === true,
  }));
}

function cloneAmounts(
  items: readonly MonthAmount[] | undefined,
): MonthAmount[] {
  return (items ?? []).map((item) => ({
    month: { year: item.month.year, month: item.month.month },
    categoryId: item.categoryId,
    amount: item.amount,
  }));
}

function cloneRecurrent(
  items: readonly RecurrentSegment[] | undefined,
): RecurrentSegment[] {
  return (items ?? []).map((item) => {
    const segment: RecurrentSegment = {
      amount: item.amount,
      description: item.description,
      start: { year: item.start.year, month: item.start.month },
    };
    if (item.end) {
      segment.end = { year: item.end.year, month: item.end.month };
    }
    return segment;
  });
}

function nextIdFrom(items: readonly { id: string }[]): number {
  let next = 1;
  for (const item of items) {
    const id = Number(item.id);
    if (Number.isInteger(id) && id >= next) {
      next = id + 1;
    }
  }
  return next;
}
