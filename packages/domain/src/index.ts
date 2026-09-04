export type User = {
  id: string;
  email: string;
  timezone: string;
};

export type ExpenseCategory = {
  id: string;
  name: string;
};

export type Expense = {
  id: string;
  categoryId: string;
  amount: number;
  date: string;
  description: string;
};

export type Month = {
  year: number;
  month: number;
};

export type LedgerSnapshot = {
  month: Month;
  categories: ExpenseCategory[];
  expenses: Expense[];
};

export type Ledger = {
  createExpenseCategory(user: User, input: { name: string }): ExpenseCategory;
  editExpenseCategory(user: User, id: string, input: { name: string }): ExpenseCategory;
  addExpense(
    user: User,
    input: { categoryId: string; amount: number; date: string; description: string },
  ): Expense;
  editExpense(
    user: User,
    id: string,
    input: { categoryId: string; amount: number; date: string; description: string },
  ): Expense;
  deleteExpense(user: User, id: string): void;
  snapshot(user: User): LedgerSnapshot;
};

export class UnknownCategoryError extends Error {
  constructor() {
    super("unknown expense category");
    this.name = "UnknownCategoryError";
  }
}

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

export class InvalidNameError extends Error {
  constructor() {
    super("category name is required");
    this.name = "InvalidNameError";
  }
}

export class DuplicateCategoryError extends Error {
  constructor() {
    super("an expense category with that name already exists");
    this.name = "DuplicateCategoryError";
  }
}

export function createLedger(options: { now?: () => Date } = {}): Ledger {
  const now = options.now ?? (() => new Date());
  const categoriesByUser = new Map<string, ExpenseCategory[]>();
  const expensesByUser = new Map<string, Expense[]>();
  let nextId = 1;

  return {
    createExpenseCategory(user, input) {
      const name = requireName(input.name);
      const owned = categoriesByUser.get(user.id) ?? [];
      requireUniqueName(owned, name);
      const category = { id: String(nextId++), name };
      categoriesByUser.set(user.id, [...owned, category]);
      return category;
    },

    editExpenseCategory(user, id, input) {
      const owned = categoriesByUser.get(user.id) ?? [];
      const index = owned.findIndex((category) => category.id === id);
      if (index < 0) {
        throw new UnknownCategoryError();
      }
      const name = requireName(input.name);
      requireUniqueName(owned.filter((category) => category.id !== id), name);
      const updated = { ...owned[index], name };
      const next = owned.slice();
      next.splice(index, 1, updated);
      categoriesByUser.set(user.id, next);
      return updated;
    },

    addExpense(user, input) {
      const expense = makeExpense(categoriesByUser, user.id, String(nextId++), input);
      expensesByUser.set(user.id, [...(expensesByUser.get(user.id) ?? []), expense]);
      return expense;
    },

    editExpense(user, id, input) {
      const owned = expensesByUser.get(user.id) ?? [];
      const index = owned.findIndex((expense) => expense.id === id);
      if (index < 0) {
        throw new UnknownExpenseError();
      }
      const updated = makeExpense(categoriesByUser, user.id, id, input);
      const next = owned.slice();
      next.splice(index, 1, updated);
      expensesByUser.set(user.id, next);
      return updated;
    },

    deleteExpense(user, id) {
      const owned = expensesByUser.get(user.id) ?? [];
      const index = owned.findIndex((expense) => expense.id === id);
      if (index < 0) {
        throw new UnknownExpenseError();
      }
      const next = owned.slice();
      next.splice(index, 1);
      expensesByUser.set(user.id, next);
    },

    snapshot(user) {
      const month = monthInTimezone(now(), user.timezone);
      return {
        month,
        categories: categoriesByUser.get(user.id) ?? [],
        expenses: (expensesByUser.get(user.id) ?? []).filter((expense) =>
          inMonth(expense.date, month),
        ),
      };
    },
  };
}

function makeExpense(
  categoriesByUser: Map<string, ExpenseCategory[]>,
  userId: string,
  id: string,
  input: { categoryId: string; amount: number; date: string; description: string },
): Expense {
  requireCategory(categoriesByUser, userId, input.categoryId);
  if (!(input.amount > 0) || !Number.isFinite(input.amount)) {
    throw new InvalidAmountError();
  }
  return {
    id,
    categoryId: input.categoryId,
    amount: input.amount,
    date: input.date,
    description: input.description,
  };
}

function requireCategory(
  categoriesByUser: Map<string, ExpenseCategory[]>,
  userId: string,
  categoryId: string,
): void {
  if (!(categoriesByUser.get(userId) ?? []).some((category) => category.id === categoryId)) {
    throw new UnknownCategoryError();
  }
}

function requireName(value: string): string {
  const name = value.trim();
  if (!name) {
    throw new InvalidNameError();
  }
  return name;
}

function requireUniqueName(owned: ExpenseCategory[], name: string): void {
  if (owned.some((category) => category.name.toLowerCase() === name.toLowerCase())) {
    throw new DuplicateCategoryError();
  }
}

function inMonth(date: string, month: Month): boolean {
  const [year, monthNumber] = date.split("-").map(Number);
  return year === month.year && monthNumber === month.month;
}

function monthInTimezone(at: Date, timezone: string): Month {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "numeric",
  }).formatToParts(at);
  const year = Number(parts.find((part) => part.type === "year")?.value);
  const month = Number(parts.find((part) => part.type === "month")?.value);
  return { year, month };
}
