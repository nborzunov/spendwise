import {
  type Books,
  emptyBooks,
  type MonthAmount,
  nextIdAfter,
  type User,
} from "@finance-tracker/domain";
import type { BooksStore } from "./books-store.ts";
import type { Database, IdempotencyRecord, Tx } from "./database.ts";

type State = {
  usersByEmail: Map<string, User>;
  usersById: Map<string, User>;
  books: Map<string, Books>;
  telegram: Map<string, string>;
  keys: Map<string, Map<string, IdempotencyRecord>>;
};

export function fakeDatabase(): BooksStore & Database {
  const state: State = {
    usersByEmail: new Map(),
    usersById: new Map(),
    books: new Map(),
    telegram: new Map(),
    keys: new Map(),
  };

  function booksFor(userId: string): Books {
    return state.books.get(userId) ?? emptyBooks();
  }

  function putBooks(userId: string, books: Books): void {
    state.books.set(userId, books);
  }

  const tx: Tx = {
    expenses: {
      async categoryExists(userId, categoryId) {
        return booksFor(userId).categories.some((category) => category.id === categoryId);
      },
      async find(userId, id) {
        const expense = booksFor(userId).expenses.find((item) => item.id === id);
        return expense ? { ...expense } : undefined;
      },
      async listForCategory(userId, categoryId) {
        return booksFor(userId)
          .expenses.filter((item) => item.categoryId === categoryId)
          .map((item) => ({ ...item }));
      },
      async insert(userId, expense) {
        const books = booksFor(userId);
        putBooks(userId, { ...books, expenses: [...books.expenses, { ...expense }] });
      },
      async update(userId, expense) {
        const books = booksFor(userId);
        putBooks(userId, {
          ...books,
          expenses: books.expenses.map((item) => (item.id === expense.id ? { ...expense } : item)),
        });
      },
      async remove(userId, id) {
        const books = booksFor(userId);
        putBooks(userId, {
          ...books,
          expenses: books.expenses.filter((item) => item.id !== id),
        });
      },
    },
    incomes: {
      async find(userId, id) {
        const income = booksFor(userId).incomes.find((item) => item.id === id);
        return income ? { ...income } : undefined;
      },
      async insert(userId, income) {
        const books = booksFor(userId);
        putBooks(userId, { ...books, incomes: [...books.incomes, { ...income }] });
      },
      async update(userId, income) {
        const books = booksFor(userId);
        putBooks(userId, {
          ...books,
          incomes: books.incomes.map((item) => (item.id === income.id ? { ...income } : item)),
        });
      },
      async remove(userId, id) {
        const books = booksFor(userId);
        putBooks(userId, {
          ...books,
          incomes: books.incomes.filter((item) => item.id !== id),
        });
      },
    },
    recurrent: {
      async load(userId) {
        return structuredClone(booksFor(userId).recurrent);
      },
      async save(userId, segments) {
        putBooks(userId, { ...booksFor(userId), recurrent: structuredClone(segments) });
      },
    },
    investments: {
      async categoryExists(userId, categoryId) {
        return booksFor(userId).investmentCategories.some((category) => category.id === categoryId);
      },
      async find(userId, id) {
        const investment = booksFor(userId).investments.find((item) => item.id === id);
        return investment ? { ...investment } : undefined;
      },
      async listForCategory(userId, categoryId) {
        return booksFor(userId)
          .investments.filter((item) => item.categoryId === categoryId)
          .map((item) => ({ ...item }));
      },
      async insert(userId, investment) {
        const books = booksFor(userId);
        putBooks(userId, { ...books, investments: [...books.investments, { ...investment }] });
      },
      async update(userId, investment) {
        const books = booksFor(userId);
        putBooks(userId, {
          ...books,
          investments: books.investments.map((item) =>
            item.id === investment.id ? { ...investment } : item,
          ),
        });
      },
      async remove(userId, id) {
        const books = booksFor(userId);
        putBooks(userId, {
          ...books,
          investments: books.investments.filter((item) => item.id !== id),
        });
      },
    },
    categories: {
      async listExpense(userId) {
        return structuredClone(booksFor(userId).categories);
      },
      async listInvestment(userId) {
        return structuredClone(booksFor(userId).investmentCategories);
      },
      async upsertExpense(userId, category) {
        const books = booksFor(userId);
        const index = books.categories.findIndex((item) => item.id === category.id);
        if (index < 0) {
          putBooks(userId, {
            ...books,
            categories: [...books.categories, structuredClone(category)],
          });
          return;
        }
        const categories = books.categories.slice();
        categories[index] = structuredClone(category);
        putBooks(userId, { ...books, categories });
      },
      async upsertInvestment(userId, category) {
        const books = booksFor(userId);
        const index = books.investmentCategories.findIndex((item) => item.id === category.id);
        if (index < 0) {
          putBooks(userId, {
            ...books,
            investmentCategories: [...books.investmentCategories, structuredClone(category)],
          });
          return;
        }
        const investmentCategories = books.investmentCategories.slice();
        investmentCategories[index] = structuredClone(category);
        putBooks(userId, { ...books, investmentCategories });
      },
      async replaceExpense(userId, categories) {
        putBooks(userId, { ...booksFor(userId), categories: structuredClone(categories) });
      },
      async replaceInvestment(userId, categories) {
        putBooks(userId, {
          ...booksFor(userId),
          investmentCategories: structuredClone(categories),
        });
      },
      async removeExpense(userId, id) {
        const books = booksFor(userId);
        putBooks(userId, {
          ...books,
          categories: books.categories.filter((category) => category.id !== id),
        });
      },
      async removeInvestment(userId, id) {
        const books = booksFor(userId);
        putBooks(userId, {
          ...books,
          investmentCategories: books.investmentCategories.filter(
            (category) => category.id !== id,
          ),
        });
      },
    },
    snapshot: {
      async load(userId) {
        return structuredClone(booksFor(userId));
      },
    },
    limits: {
      async listLimits(userId) {
        return structuredClone(booksFor(userId).limits);
      },
      async listTargets(userId) {
        return structuredClone(booksFor(userId).targets);
      },
      async listLimitsForCategory(userId, categoryId) {
        return structuredClone(
          booksFor(userId).limits.filter((amount) => amount.categoryId === categoryId),
        );
      },
      async listTargetsForCategory(userId, categoryId) {
        return structuredClone(
          booksFor(userId).targets.filter((amount) => amount.categoryId === categoryId),
        );
      },
      async upsertLimit(userId, entry) {
        putBooks(userId, {
          ...booksFor(userId),
          limits: putAmount(booksFor(userId).limits, entry),
        });
      },
      async upsertTarget(userId, entry) {
        putBooks(userId, {
          ...booksFor(userId),
          targets: putAmount(booksFor(userId).targets, entry),
        });
      },
      async removeLimitsForCategory(userId, categoryId) {
        const books = booksFor(userId);
        putBooks(userId, {
          ...books,
          limits: books.limits.filter((amount) => amount.categoryId !== categoryId),
        });
      },
      async removeTargetsForCategory(userId, categoryId) {
        const books = booksFor(userId);
        putBooks(userId, {
          ...books,
          targets: books.targets.filter((amount) => amount.categoryId !== categoryId),
        });
      },
    },
    cash: {
      async saveOpening(userId, opening) {
        putBooks(userId, { ...booksFor(userId), opening });
      },
    },
    features: {
      async loadDisabled(userId) {
        return [...booksFor(userId).disabledFeatures];
      },
      async saveDisabled(userId, disabled) {
        putBooks(userId, { ...booksFor(userId), disabledFeatures: [...disabled] });
      },
    },
    idempotency: {
      async find(userId, key) {
        const record = state.keys.get(userId)?.get(key);
        return record ? { ...record } : undefined;
      },
      async save(userId, key, kind, rowId) {
        const keys = state.keys.get(userId) ?? new Map();
        keys.set(key, { kind, rowId });
        state.keys.set(userId, keys);
      },
    },
    ids: {
      async next(userId) {
        return String(nextIdAfter(booksFor(userId)));
      },
    },
  };

  let txQueue: Promise<void> = Promise.resolve();

  async function transaction<T>(run: (tx: Tx) => Promise<T>): Promise<T> {
    const runExclusive = async (): Promise<T> => {
      const books = structuredClone(state.books);
      const keys = structuredClone(state.keys);
      try {
        return await run(tx);
      } catch (error) {
        state.books = books;
        state.keys = keys;
        throw error;
      }
    };
    const result = txQueue.then(runExclusive, runExclusive);
    txQueue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  async function loadUser(email: string): Promise<User | undefined> {
    const user = state.usersByEmail.get(email);
    return user ? { ...user } : undefined;
  }

  async function loadUserById(id: string): Promise<User | undefined> {
    const user = state.usersById.get(id);
    return user ? { ...user } : undefined;
  }

  async function saveUser(user: User): Promise<void> {
    state.usersByEmail.set(user.email, { ...user });
    state.usersById.set(user.id, { ...user });
  }

  async function loadBooks(userId: string): Promise<Books | undefined> {
    const stored = state.books.get(userId);
    return stored ? structuredClone(stored) : undefined;
  }

  async function linkTelegram(telegramUserId: string, userId: string): Promise<void> {
    state.telegram.set(telegramUserId, userId);
  }

  async function userIdForTelegram(telegramUserId: string): Promise<string | undefined> {
    return state.telegram.get(telegramUserId);
  }

  return {
    transaction,
    loadUser,
    loadUserById,
    saveUser,
    loadBooks,
    linkTelegram,
    userIdForTelegram,
  };
}

function putAmount(amounts: readonly MonthAmount[], entry: MonthAmount): MonthAmount[] {
  const index = amounts.findIndex(
    (amount) =>
      amount.categoryId === entry.categoryId &&
      amount.month.year === entry.month.year &&
      amount.month.month === entry.month.month,
  );
  const next = { ...entry, month: { year: entry.month.year, month: entry.month.month } };
  if (index < 0) {
    return [...amounts, next];
  }
  const copy = amounts.slice();
  copy[index] = next;
  return copy;
}
