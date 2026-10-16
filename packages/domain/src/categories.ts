import type { Books } from "./books.ts";

export type ExpenseCategory = {
  id: string;
  name: string;
  defaultLimit: number;
  /** Archived Categories drop out of the pickers and out of Months they have no Expenses in. */
  archived: boolean;
};

export type InvestmentCategory = {
  id: string;
  name: string;
  defaultTarget: number;
  archived: boolean;
};

export type CategoryKind = "expense" | "investment";

export type CategoryInput = {
  name: string;
  defaultLimit?: number;
};

export type InvestmentCategoryInput = {
  name: string;
  defaultTarget?: number;
};

export class UnknownCategoryError extends Error {
  constructor() {
    super("unknown expense category");
    this.name = "UnknownCategoryError";
  }
}

export class UnknownInvestmentCategoryError extends Error {
  constructor() {
    super("unknown investment category");
    this.name = "UnknownInvestmentCategoryError";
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

export class DuplicateInvestmentCategoryError extends Error {
  constructor() {
    super("an investment category with that name already exists");
    this.name = "DuplicateInvestmentCategoryError";
  }
}

export class InvalidLimitError extends Error {
  constructor() {
    super("limit must not be negative");
    this.name = "InvalidLimitError";
  }
}

export class InvalidTargetError extends Error {
  constructor() {
    super("target must not be negative");
    this.name = "InvalidTargetError";
  }
}

export class InvalidCategoryKindError extends Error {
  constructor() {
    super("category kind must be expense or investment");
    this.name = "InvalidCategoryKindError";
  }
}

export function requireCategoryKind(kind: unknown): CategoryKind {
  if (kind !== "expense" && kind !== "investment") {
    throw new InvalidCategoryKindError();
  }
  return kind;
}

export function requireLimit(value: number): number {
  if (!(value >= 0) || !Number.isFinite(value)) {
    throw new InvalidLimitError();
  }
  return value;
}

export function requireTarget(value: number): number {
  if (!(value >= 0) || !Number.isFinite(value)) {
    throw new InvalidTargetError();
  }
  return value;
}

export function expenseCategoryFrom(
  id: string,
  input: CategoryInput,
  siblings: readonly ExpenseCategory[],
): ExpenseCategory {
  return {
    id,
    ...requireCategoryFields(siblings, input),
    archived: false,
  };
}

export function investmentCategoryFrom(
  id: string,
  input: InvestmentCategoryInput,
  siblings: readonly InvestmentCategory[],
): InvestmentCategory {
  return {
    id,
    ...requireInvestmentCategoryFields(siblings, input),
    archived: false,
  };
}

export function editedExpenseCategory(
  current: ExpenseCategory,
  input: CategoryInput,
  siblingsWithoutCurrent: readonly ExpenseCategory[],
): ExpenseCategory {
  return {
    id: current.id,
    ...requireCategoryFields(siblingsWithoutCurrent, {
      name: input.name,
      defaultLimit: input.defaultLimit ?? current.defaultLimit,
    }),
    archived: current.archived,
  };
}

export function editedInvestmentCategory(
  current: InvestmentCategory,
  input: InvestmentCategoryInput,
  siblingsWithoutCurrent: readonly InvestmentCategory[],
): InvestmentCategory {
  return {
    id: current.id,
    ...requireInvestmentCategoryFields(siblingsWithoutCurrent, {
      name: input.name,
      defaultTarget: input.defaultTarget ?? current.defaultTarget,
    }),
    archived: current.archived,
  };
}

export function archivedCategory<T extends { archived: boolean }>(
  category: T,
  archived: boolean,
): T {
  return { ...category, archived };
}

export function createExpenseCategory(
  books: Books,
  id: string,
  input: CategoryInput,
): { books: Books; category: ExpenseCategory } {
  const category = expenseCategoryFrom(id, input, books.categories);
  return {
    books: { ...books, categories: [...books.categories, category] },
    category,
  };
}

export function editExpenseCategory(
  books: Books,
  id: string,
  input: CategoryInput,
): { books: Books; category: ExpenseCategory } {
  const index = books.categories.findIndex((category) => category.id === id);
  if (index < 0) {
    throw new UnknownCategoryError();
  }
  const category = editedExpenseCategory(
    books.categories[index],
    input,
    books.categories.filter((sibling) => sibling.id !== id),
  );
  const categories = books.categories.slice();
  categories[index] = category;
  return { books: { ...books, categories }, category };
}

export function createInvestmentCategory(
  books: Books,
  id: string,
  input: InvestmentCategoryInput,
): { books: Books; category: InvestmentCategory } {
  const category = investmentCategoryFrom(
    id,
    input,
    books.investmentCategories,
  );
  return {
    books: {
      ...books,
      investmentCategories: [...books.investmentCategories, category],
    },
    category,
  };
}

export function editInvestmentCategory(
  books: Books,
  id: string,
  input: InvestmentCategoryInput,
): { books: Books; category: InvestmentCategory } {
  const index = books.investmentCategories.findIndex(
    (category) => category.id === id,
  );
  if (index < 0) {
    throw new UnknownInvestmentCategoryError();
  }
  const category = editedInvestmentCategory(
    books.investmentCategories[index],
    input,
    books.investmentCategories.filter((sibling) => sibling.id !== id),
  );
  const investmentCategories = books.investmentCategories.slice();
  investmentCategories[index] = category;
  return { books: { ...books, investmentCategories }, category };
}

export function reorderCategories(
  books: Books,
  kind: CategoryKind,
  ids: readonly string[],
): Books {
  if (kind === "investment") {
    return {
      ...books,
      investmentCategories: reordered(
        books.investmentCategories,
        ids,
        UnknownInvestmentCategoryError,
      ),
    };
  }
  return {
    ...books,
    categories: reordered(books.categories, ids, UnknownCategoryError),
  };
}

export function setCategoryArchived(
  books: Books,
  id: string,
  archived: boolean,
): Books {
  const expenseIndex = books.categories.findIndex(
    (category) => category.id === id,
  );
  if (expenseIndex >= 0) {
    const categories = books.categories.slice();
    categories[expenseIndex] = archivedCategory(
      books.categories[expenseIndex],
      archived,
    );
    return { ...books, categories };
  }
  const investmentIndex = books.investmentCategories.findIndex(
    (category) => category.id === id,
  );
  if (investmentIndex < 0) {
    throw new UnknownCategoryError();
  }
  const investmentCategories = books.investmentCategories.slice();
  investmentCategories[investmentIndex] = archivedCategory(
    books.investmentCategories[investmentIndex],
    archived,
  );
  return { ...books, investmentCategories };
}

export function changeKind(
  books: Books,
  id: string,
  kind: CategoryKind,
): { books: Books; changed: boolean } {
  if (kind === "investment") {
    return expenseCategoryToInvestment(books, id);
  }
  return investmentCategoryToExpense(books, id);
}

export function categoriesInMonth<T extends { id: string; archived: boolean }>(
  categories: readonly T[],
  transactions: readonly { categoryId: string }[],
): T[] {
  return categories.filter(
    (category) =>
      !category.archived ||
      transactions.some(
        (transaction) => transaction.categoryId === category.id,
      ),
  );
}

function expenseCategoryToInvestment(
  books: Books,
  id: string,
): { books: Books; changed: boolean } {
  const moving = books.categories.find((category) => category.id === id);
  if (!moving) {
    if (books.investmentCategories.some((category) => category.id === id)) {
      return { books, changed: false };
    }
    throw new UnknownCategoryError();
  }
  requireUniqueName(
    books.investmentCategories,
    moving.name,
    DuplicateInvestmentCategoryError,
  );
  const claimed = claimTransactions(books.expenses, id);
  return {
    changed: true,
    books: {
      ...books,
      categories: books.categories.filter((category) => category.id !== id),
      investmentCategories: [
        ...books.investmentCategories,
        {
          id,
          name: moving.name,
          defaultTarget: moving.defaultLimit,
          archived: moving.archived,
        },
      ],
      expenses: books.expenses.filter((expense) => expense.categoryId !== id),
      investments: [...books.investments, ...claimed],
    },
  };
}

function investmentCategoryToExpense(
  books: Books,
  id: string,
): { books: Books; changed: boolean } {
  const moving = books.investmentCategories.find(
    (category) => category.id === id,
  );
  if (!moving) {
    if (books.categories.some((category) => category.id === id)) {
      return { books, changed: false };
    }
    throw new UnknownInvestmentCategoryError();
  }
  requireUniqueName(books.categories, moving.name, DuplicateCategoryError);
  const claimed = claimTransactions(books.investments, id);
  return {
    changed: true,
    books: {
      ...books,
      investmentCategories: books.investmentCategories.filter(
        (category) => category.id !== id,
      ),
      categories: [
        ...books.categories,
        {
          id,
          name: moving.name,
          defaultLimit: moving.defaultTarget,
          archived: moving.archived,
        },
      ],
      investments: books.investments.filter(
        (investment) => investment.categoryId !== id,
      ),
      expenses: [...books.expenses, ...claimed],
    },
  };
}

function claimTransactions<T extends { categoryId: string }>(
  transactions: readonly T[],
  categoryId: string,
): T[] {
  return transactions
    .filter((transaction) => transaction.categoryId === categoryId)
    .map((transaction) => ({ ...transaction }));
}

function requireCategoryFields(
  siblings: readonly ExpenseCategory[],
  input: CategoryInput,
): { name: string; defaultLimit: number } {
  const name = requireName(input.name);
  requireUniqueName(siblings, name, DuplicateCategoryError);
  return { name, defaultLimit: requireLimit(input.defaultLimit ?? 0) };
}

function requireInvestmentCategoryFields(
  siblings: readonly InvestmentCategory[],
  input: InvestmentCategoryInput,
): { name: string; defaultTarget: number } {
  const name = requireName(input.name);
  requireUniqueName(siblings, name, DuplicateInvestmentCategoryError);
  return { name, defaultTarget: requireTarget(input.defaultTarget ?? 0) };
}

function requireName(value: string): string {
  const name = value.trim();
  if (!name) {
    throw new InvalidNameError();
  }
  return name;
}

function requireUniqueName(
  owned: readonly { name: string }[],
  name: string,
  DuplicateError: new () => Error,
): void {
  if (
    owned.some((category) => category.name.toLowerCase() === name.toLowerCase())
  ) {
    throw new DuplicateError();
  }
}

function reordered<T extends { id: string }>(
  owned: readonly T[],
  ids: readonly string[],
  UnknownError: new () => Error,
): T[] {
  const byId = new Map(owned.map((item) => [item.id, item]));
  const named: T[] = [];
  for (const id of ids) {
    const item = byId.get(id);
    if (!item) {
      throw new UnknownError();
    }
    named.push(item);
  }
  const queue = named.slice();
  const namedIds = new Set(ids);
  return owned.map((item) => (namedIds.has(item.id) ? queue.shift()! : item));
}
