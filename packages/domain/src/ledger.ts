import {
  acceptBooks,
  type Books,
  copyBooks,
  emptyBooks,
  nextIdAfter,
  type User,
} from "./books.ts";
import { setOpening as setOpeningOn } from "./cash.ts";
import {
  type CategoryInput,
  type CategoryKind,
  changeKind,
  createExpenseCategory as createExpenseCategoryOn,
  createInvestmentCategory as createInvestmentCategoryOn,
  type ExpenseCategory,
  editExpenseCategory as editExpenseCategoryOn,
  editInvestmentCategory as editInvestmentCategoryOn,
  type InvestmentCategory,
  type InvestmentCategoryInput,
  reorderCategories as reorderCategoriesOn,
  setCategoryArchived as setCategoryArchivedOn,
} from "./categories.ts";
import {
  addExpense as addExpenseOn,
  deleteExpense as deleteExpenseOn,
  type Expense,
  editExpense as editExpenseOn,
} from "./expenses.ts";
import { setFeature as setFeatureOn } from "./features.ts";
import {
  addIncome as addIncomeOn,
  clearRecurrentIncome as clearRecurrentIncomeOn,
  deleteIncome as deleteIncomeOn,
  editIncome as editIncomeOn,
  type Income,
  type RecurrentIncome,
  setRecurrentIncome as setRecurrentIncomeOn,
} from "./income.ts";
import {
  addInvestment as addInvestmentOn,
  deleteInvestment as deleteInvestmentOn,
  editInvestment as editInvestmentOn,
  type Investment,
} from "./investments.ts";
import {
  moveMonthAmounts,
  setMonthLimit as setMonthLimitOn,
  setMonthTarget as setMonthTargetOn,
} from "./limits.ts";
import { type Month, monthInTimezone } from "./month.ts";
import { type LedgerSnapshot, viewMonth } from "./snapshot.ts";

export type Ledger = {
  createExpenseCategory(user: User, input: CategoryInput): ExpenseCategory;
  editExpenseCategory(
    user: User,
    id: string,
    input: CategoryInput,
  ): ExpenseCategory;
  createInvestmentCategory(
    user: User,
    input: InvestmentCategoryInput,
  ): InvestmentCategory;
  editInvestmentCategory(
    user: User,
    id: string,
    input: InvestmentCategoryInput,
  ): InvestmentCategory;
  reorderCategories(
    user: User,
    kind: CategoryKind,
    ids: readonly string[],
  ): void;
  changeCategoryKind(user: User, id: string, kind: CategoryKind): void;
  setCategoryArchived(user: User, id: string, archived: boolean): void;
  addExpense(
    user: User,
    input: {
      categoryId: string;
      amount: number;
      date: string;
      description: string;
    },
  ): Expense;
  editExpense(
    user: User,
    id: string,
    input: {
      categoryId: string;
      amount: number;
      date: string;
      description: string;
    },
  ): Expense;
  deleteExpense(user: User, id: string): void;
  addInvestment(
    user: User,
    input: {
      categoryId: string;
      amount: number;
      date: string;
      description: string;
    },
  ): Investment;
  editInvestment(
    user: User,
    id: string,
    input: {
      categoryId: string;
      amount: number;
      date: string;
      description: string;
    },
  ): Investment;
  deleteInvestment(user: User, id: string): void;
  addIncome(
    user: User,
    input: { amount: number; date: string; description: string },
  ): Income;
  editIncome(
    user: User,
    id: string,
    input: { amount: number; date: string; description: string },
  ): Income;
  deleteIncome(user: User, id: string): void;
  setRecurrentIncome(
    user: User,
    input: { amount: number; description: string },
  ): RecurrentIncome;
  clearRecurrentIncome(user: User): void;
  setMonthLimit(
    user: User,
    categoryId: string,
    limit: number,
    month?: Month,
  ): void;
  setMonthTarget(
    user: User,
    categoryId: string,
    target: number,
    month?: Month,
  ): void;
  setOpening(user: User, opening: number): void;
  setFeature(user: User, id: string, enabled: boolean): void;
  snapshot(user: User, month?: Month): LedgerSnapshot;
  exportBooks(user: User): Books;
  importBooks(user: User, books: Books): void;
  forget(user: User): void;
};

export function createLedger(options: { now?: () => Date } = {}): Ledger {
  const now = options.now ?? (() => new Date());
  const booksByUser = new Map<string, Books>();
  let nextId = 1;

  function booksFor(userId: string): Books {
    return booksByUser.get(userId) ?? emptyBooks();
  }

  function save(userId: string, books: Books): void {
    booksByUser.set(userId, books);
  }

  function allocate(): string {
    const id = String(nextId);
    nextId += 1;
    return id;
  }

  function monthFor(user: User, month?: Month): Month {
    return month ?? monthInTimezone(now(), user.timezone);
  }

  return {
    createExpenseCategory(user, input) {
      const created = createExpenseCategoryOn(
        booksFor(user.id),
        allocate(),
        input,
      );
      save(user.id, created.books);
      return created.category;
    },

    editExpenseCategory(user, id, input) {
      const edited = editExpenseCategoryOn(booksFor(user.id), id, input);
      save(user.id, edited.books);
      return edited.category;
    },

    createInvestmentCategory(user, input) {
      const created = createInvestmentCategoryOn(
        booksFor(user.id),
        allocate(),
        input,
      );
      save(user.id, created.books);
      return created.category;
    },

    editInvestmentCategory(user, id, input) {
      const edited = editInvestmentCategoryOn(booksFor(user.id), id, input);
      save(user.id, edited.books);
      return edited.category;
    },

    reorderCategories(user, kind, ids) {
      save(user.id, reorderCategoriesOn(booksFor(user.id), kind, ids));
    },

    changeCategoryKind(user, id, kind) {
      const changed = changeKind(booksFor(user.id), id, kind);
      const next = changed.changed
        ? moveMonthAmounts(changed.books, id, kind)
        : changed.books;
      save(user.id, next);
    },

    setCategoryArchived(user, id, archived) {
      save(user.id, setCategoryArchivedOn(booksFor(user.id), id, archived));
    },

    addExpense(user, input) {
      const added = addExpenseOn(booksFor(user.id), allocate(), input);
      save(user.id, added.books);
      return added.expense;
    },

    editExpense(user, id, input) {
      const edited = editExpenseOn(booksFor(user.id), id, input);
      save(user.id, edited.books);
      return edited.expense;
    },

    deleteExpense(user, id) {
      save(user.id, deleteExpenseOn(booksFor(user.id), id));
    },

    addInvestment(user, input) {
      const added = addInvestmentOn(booksFor(user.id), allocate(), input);
      save(user.id, added.books);
      return added.investment;
    },

    editInvestment(user, id, input) {
      const edited = editInvestmentOn(booksFor(user.id), id, input);
      save(user.id, edited.books);
      return edited.investment;
    },

    deleteInvestment(user, id) {
      save(user.id, deleteInvestmentOn(booksFor(user.id), id));
    },

    addIncome(user, input) {
      const added = addIncomeOn(booksFor(user.id), allocate(), input);
      save(user.id, added.books);
      return added.income;
    },

    editIncome(user, id, input) {
      const edited = editIncomeOn(booksFor(user.id), id, input);
      save(user.id, edited.books);
      return edited.income;
    },

    deleteIncome(user, id) {
      save(user.id, deleteIncomeOn(booksFor(user.id), id));
    },

    setRecurrentIncome(user, input) {
      const set = setRecurrentIncomeOn(
        booksFor(user.id),
        input,
        monthInTimezone(now(), user.timezone),
      );
      save(user.id, set.books);
      return set.income;
    },

    clearRecurrentIncome(user) {
      save(
        user.id,
        clearRecurrentIncomeOn(
          booksFor(user.id),
          monthInTimezone(now(), user.timezone),
        ),
      );
    },

    setMonthLimit(user, categoryId, limit, month) {
      save(
        user.id,
        setMonthLimitOn(
          booksFor(user.id),
          categoryId,
          limit,
          monthFor(user, month),
        ),
      );
    },

    setMonthTarget(user, categoryId, target, month) {
      save(
        user.id,
        setMonthTargetOn(
          booksFor(user.id),
          categoryId,
          target,
          monthFor(user, month),
        ),
      );
    },

    setOpening(user, opening) {
      save(user.id, setOpeningOn(booksFor(user.id), opening));
    },

    setFeature(user, id, enabled) {
      save(user.id, setFeatureOn(booksFor(user.id), id, enabled));
    },

    snapshot(user, month) {
      const viewed = viewMonth(booksFor(user.id), user.timezone, now(), month);
      save(user.id, viewed.books);
      return viewed.snapshot;
    },

    exportBooks(user) {
      return copyBooks(booksFor(user.id));
    },

    importBooks(user, books) {
      const imported = acceptBooks(books);
      save(user.id, imported);
      nextId = Math.max(nextId, nextIdAfter(imported));
    },

    forget(user) {
      booksByUser.delete(user.id);
    },
  };
}
