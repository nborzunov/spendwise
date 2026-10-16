import type { Books } from "./books.ts";
import { UnknownCategoryError } from "./categories.ts";

export type Expense = {
  id: string;
  categoryId: string;
  amount: number;
  date: string;
  description: string;
};

export type ExpenseInput = {
  categoryId: string;
  amount: number;
  date: string;
  description: string;
};

export class UnknownExpenseError extends Error {
  constructor() {
    super("unknown expense");
    this.name = "UnknownExpenseError";
  }
}

export class InvalidAmountError extends Error {
  constructor() {
    super("amount must be greater than zero");
    this.name = "InvalidAmountError";
  }
}

export function requireAmount(amount: number): number {
  if (!(amount > 0) || !Number.isFinite(amount)) {
    throw new InvalidAmountError();
  }
  return amount;
}

export function expenseFrom(id: string, input: ExpenseInput, categoryKnown: boolean): Expense {
  if (!categoryKnown) {
    throw new UnknownCategoryError();
  }
  return {
    id,
    categoryId: input.categoryId,
    amount: requireAmount(input.amount),
    date: input.date,
    description: input.description,
  };
}

export function addExpense(
  books: Books,
  id: string,
  input: ExpenseInput,
): { books: Books; expense: Expense } {
  const expense = makeExpense(books, id, input);
  return {
    books: { ...books, expenses: [...books.expenses, expense] },
    expense,
  };
}

export function editExpense(
  books: Books,
  id: string,
  input: ExpenseInput,
): { books: Books; expense: Expense } {
  const index = books.expenses.findIndex((expense) => expense.id === id);
  if (index < 0) {
    throw new UnknownExpenseError();
  }
  const expense = makeExpense(books, id, input);
  const expenses = books.expenses.slice();
  expenses[index] = expense;
  return { books: { ...books, expenses }, expense };
}

export function deleteExpense(books: Books, id: string): Books {
  const index = books.expenses.findIndex((expense) => expense.id === id);
  if (index < 0) {
    throw new UnknownExpenseError();
  }
  const expenses = books.expenses.slice();
  expenses.splice(index, 1);
  return { ...books, expenses };
}

function makeExpense(books: Books, id: string, input: ExpenseInput): Expense {
  return expenseFrom(
    id,
    input,
    books.categories.some((category) => category.id === input.categoryId),
  );
}
