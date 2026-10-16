import type { Books } from "./books.ts";
import type { ExpenseCategory, InvestmentCategory } from "./categories.ts";
import {
  requireLimit,
  requireTarget,
  UnknownCategoryError,
  UnknownInvestmentCategoryError,
} from "./categories.ts";
import type { Month } from "./month.ts";

export type MonthLimit = {
  categoryId: string;
  limit: number;
  spent: number;
  overspend: boolean;
};

export type MonthTarget = {
  categoryId: string;
  target: number;
  invested: number;
  success: boolean;
};

export type MonthAmount = {
  month: Month;
  categoryId: string;
  amount: number;
};

export function setMonthLimitAmounts(
  amounts: readonly MonthAmount[],
  categories: readonly ExpenseCategory[],
  categoryId: string,
  limit: number,
  month: Month,
): MonthAmount[] {
  if (!categories.some((category) => category.id === categoryId)) {
    throw new UnknownCategoryError();
  }
  const amount = requireLimit(limit);
  const copied = rememberLimits(amounts, month, categories);
  return putAmount(copied, month, categoryId, amount);
}

export function setMonthTargetAmounts(
  amounts: readonly MonthAmount[],
  categories: readonly InvestmentCategory[],
  categoryId: string,
  target: number,
  month: Month,
): MonthAmount[] {
  if (!categories.some((category) => category.id === categoryId)) {
    throw new UnknownInvestmentCategoryError();
  }
  const amount = requireTarget(target);
  const copied = rememberTargets(amounts, month, categories);
  return putAmount(copied, month, categoryId, amount);
}

export function setMonthLimit(
  books: Books,
  categoryId: string,
  limit: number,
  month: Month,
): Books {
  return {
    ...books,
    limits: setMonthLimitAmounts(
      books.limits,
      books.categories,
      categoryId,
      limit,
      month,
    ),
  };
}

export function setMonthTarget(
  books: Books,
  categoryId: string,
  target: number,
  month: Month,
): Books {
  return {
    ...books,
    targets: setMonthTargetAmounts(
      books.targets,
      books.investmentCategories,
      categoryId,
      target,
      month,
    ),
  };
}

export function moveMonthAmounts(
  books: Books,
  categoryId: string,
  kind: "expense" | "investment",
): Books {
  if (kind === "investment") {
    return moveAmounts(books, categoryId, "limits", "targets");
  }
  return moveAmounts(books, categoryId, "targets", "limits");
}

export function rememberLimits(
  amounts: readonly MonthAmount[],
  month: Month,
  categories: readonly ExpenseCategory[],
): MonthAmount[] {
  return rememberAmounts(
    amounts,
    month,
    categories.map((category) => ({
      id: category.id,
      amount: category.defaultLimit,
    })),
  );
}

export function rememberTargets(
  amounts: readonly MonthAmount[],
  month: Month,
  categories: readonly InvestmentCategory[],
): MonthAmount[] {
  return rememberAmounts(
    amounts,
    month,
    categories.map((category) => ({
      id: category.id,
      amount: category.defaultTarget,
    })),
  );
}

export function limitRows(
  categories: readonly ExpenseCategory[],
  amounts: readonly MonthAmount[],
  month: Month,
  expenses: readonly { categoryId: string; amount: number }[],
): MonthLimit[] {
  return categories.map((category) => {
    const limit =
      readAmount(amounts, month, category.id) ?? category.defaultLimit;
    const spent = expenses
      .filter((expense) => expense.categoryId === category.id)
      .reduce((sum, expense) => sum + expense.amount, 0);
    return { categoryId: category.id, limit, spent, overspend: spent > limit };
  });
}

export function targetRows(
  categories: readonly InvestmentCategory[],
  amounts: readonly MonthAmount[],
  month: Month,
  investments: readonly { categoryId: string; amount: number }[],
): MonthTarget[] {
  return categories.map((category) => {
    const target =
      readAmount(amounts, month, category.id) ?? category.defaultTarget;
    const invested = investments
      .filter((investment) => investment.categoryId === category.id)
      .reduce((sum, investment) => sum + investment.amount, 0);
    return {
      categoryId: category.id,
      target,
      invested,
      success: target > 0 && invested >= target,
    };
  });
}

function rememberAmounts(
  amounts: readonly MonthAmount[],
  month: Month,
  categories: readonly { id: string; amount: number }[],
): MonthAmount[] {
  const missing = categories.filter(
    (category) => readAmount(amounts, month, category.id) === undefined,
  );
  if (missing.length === 0) {
    return amounts as MonthAmount[];
  }
  return [
    ...amounts,
    ...missing.map((category) => ({
      month: { year: month.year, month: month.month },
      categoryId: category.id,
      amount: category.amount,
    })),
  ];
}

function putAmount(
  amounts: readonly MonthAmount[],
  month: Month,
  categoryId: string,
  amount: number,
): MonthAmount[] {
  const index = amounts.findIndex((entry) => matches(entry, month, categoryId));
  const entry: MonthAmount = {
    month: { year: month.year, month: month.month },
    categoryId,
    amount,
  };
  if (index < 0) {
    return [...amounts, entry];
  }
  const next = amounts.slice();
  next[index] = entry;
  return next;
}

function readAmount(
  amounts: readonly MonthAmount[],
  month: Month,
  categoryId: string,
): number | undefined {
  return amounts.find((entry) => matches(entry, month, categoryId))?.amount;
}

function matches(
  entry: MonthAmount,
  month: Month,
  categoryId: string,
): boolean {
  return (
    entry.categoryId === categoryId &&
    entry.month.year === month.year &&
    entry.month.month === month.month
  );
}

function moveAmounts(
  books: Books,
  categoryId: string,
  from: "limits" | "targets",
  to: "limits" | "targets",
): Books {
  const moving = books[from].filter((entry) => entry.categoryId === categoryId);
  if (moving.length === 0) {
    return books;
  }
  const remaining = books[from].filter(
    (entry) => entry.categoryId !== categoryId,
  );
  const destination = books[to].slice();
  for (const entry of moving) {
    const index = destination.findIndex((existing) =>
      matches(existing, entry.month, categoryId),
    );
    if (index < 0) {
      destination.push({
        month: { year: entry.month.year, month: entry.month.month },
        categoryId,
        amount: entry.amount,
      });
    } else {
      destination[index] = {
        month: { year: entry.month.year, month: entry.month.month },
        categoryId,
        amount: entry.amount,
      };
    }
  }
  return { ...books, [from]: remaining, [to]: destination };
}
