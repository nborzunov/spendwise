import type { Month } from "@finance-tracker/domain";
import type { Database } from "./database.ts";
import type { BooksStore } from "./books-store.ts";
import {
  createExpenseCategory,
  createInvestmentCategory,
} from "./categories.ts";
import { setOpening } from "./cash.ts";
import { addExpense } from "./expenses.ts";
import { addIncome, setRecurrentIncome } from "./income.ts";
import { addInvestment } from "./investments.ts";

export type OperatorBooks = {
  expenseCategories?: { name: string; defaultLimit?: number }[];
  investmentCategories?: { name: string; defaultTarget?: number }[];
  expenses?: { categoryName: string; amount: number; date: string; description: string }[];
  investments?: { categoryName: string; amount: number; date: string; description: string }[];
  incomes?: { amount: number; date: string; description: string }[];
  recurrentIncome?: { amount: number; description: string } | null;
  opening?: number;
};

export async function copyOperatorBooks(
  store: BooksStore & Database,
  userId: string,
  books: OperatorBooks,
  month: Month,
): Promise<void> {
  const expenseIds = new Map<string, string>();
  for (const category of books.expenseCategories ?? []) {
    const created = await createExpenseCategory(store, userId, category);
    if (created.category) {
      expenseIds.set(category.name.toLowerCase(), created.category.id);
    }
  }
  const investmentIds = new Map<string, string>();
  for (const category of books.investmentCategories ?? []) {
    const created = await createInvestmentCategory(store, userId, category);
    if (created.category) {
      investmentIds.set(category.name.toLowerCase(), created.category.id);
    }
  }
  if (books.opening !== undefined) {
    await setOpening(store, userId, books.opening);
  }
  for (const expense of books.expenses ?? []) {
    const categoryId = expenseIds.get(expense.categoryName.toLowerCase());
    if (!categoryId) {
      continue;
    }
    await addExpense(store, userId, {
      categoryId,
      amount: expense.amount,
      date: expense.date,
      description: expense.description,
    });
  }
  for (const investment of books.investments ?? []) {
    const categoryId = investmentIds.get(investment.categoryName.toLowerCase());
    if (!categoryId) {
      continue;
    }
    await addInvestment(store, userId, {
      categoryId,
      amount: investment.amount,
      date: investment.date,
      description: investment.description,
    });
  }
  for (const income of books.incomes ?? []) {
    if (books.recurrentIncome && !beforeMonth(income.date, month)) {
      continue;
    }
    await addIncome(store, userId, income);
  }
  if (books.recurrentIncome) {
    await setRecurrentIncome(store, userId, books.recurrentIncome, month);
  }
}

export function beforeMonth(date: string, month: { year: number; month: number }): boolean {
  const [year, monthNumber] = date.split("-").map(Number);
  return year < month.year || (year === month.year && monthNumber < month.month);
}
