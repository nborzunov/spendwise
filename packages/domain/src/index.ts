export type User = {
  id: string;
  email: string;
  timezone: string;
};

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

export type Expense = {
  id: string;
  categoryId: string;
  amount: number;
  date: string;
  description: string;
};

export type Investment = {
  id: string;
  categoryId: string;
  amount: number;
  date: string;
  description: string;
};

export type Income = {
  id: string;
  amount: number;
  date: string;
  description: string;
};

export type RecurrentIncome = {
  amount: number;
  description: string;
};

export type Month = {
  year: number;
  month: number;
};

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

export type FeatureId = "limits" | "income" | "investments" | "cash" | "recurrentIncome";

export type Feature = {
  id: FeatureId;
  name: string;
  enabled: boolean;
};

export type LedgerSnapshot = {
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

export type RecurrentSegment = RecurrentIncome & { start: Month; end?: Month };

export type MonthAmount = {
  month: Month;
  categoryId: string;
  amount: number;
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

export type CategoryKind = "expense" | "investment";

export type CategoryInput = {
  name: string;
  defaultLimit?: number;
};

export type InvestmentCategoryInput = {
  name: string;
  defaultTarget?: number;
};

export type Ledger = {
  createExpenseCategory(user: User, input: CategoryInput): ExpenseCategory;
  editExpenseCategory(user: User, id: string, input: CategoryInput): ExpenseCategory;
  createInvestmentCategory(user: User, input: InvestmentCategoryInput): InvestmentCategory;
  editInvestmentCategory(
    user: User,
    id: string,
    input: InvestmentCategoryInput,
  ): InvestmentCategory;
  reorderCategories(user: User, kind: CategoryKind, ids: readonly string[]): void;
  changeCategoryKind(user: User, id: string, kind: CategoryKind): void;
  setCategoryArchived(user: User, id: string, archived: boolean): void;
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
  addInvestment(
    user: User,
    input: { categoryId: string; amount: number; date: string; description: string },
  ): Investment;
  editInvestment(
    user: User,
    id: string,
    input: { categoryId: string; amount: number; date: string; description: string },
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
  setMonthLimit(user: User, categoryId: string, limit: number, month?: Month): void;
  setMonthTarget(user: User, categoryId: string, target: number, month?: Month): void;
  setOpening(user: User, opening: number): void;
  setFeature(user: User, id: string, enabled: boolean): void;
  snapshot(user: User, month?: Month): LedgerSnapshot;
  exportBooks(user: User): Books;
  importBooks(user: User, books: Books): void;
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

export class UnknownExpenseError extends Error {
  constructor() {
    super("unknown expense");
    this.name = "UnknownExpenseError";
  }
}

export class UnknownIncomeError extends Error {
  constructor() {
    super("unknown income");
    this.name = "UnknownIncomeError";
  }
}

export class UnknownInvestmentError extends Error {
  constructor() {
    super("unknown investment");
    this.name = "UnknownInvestmentError";
  }
}

export class InvalidAmountError extends Error {
  constructor() {
    super("amount must be greater than zero");
    this.name = "InvalidAmountError";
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

export class InvalidOpeningError extends Error {
  constructor() {
    super("opening must not be negative");
    this.name = "InvalidOpeningError";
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

export class UnknownFeatureError extends Error {
  constructor() {
    super("unknown feature");
    this.name = "UnknownFeatureError";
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

export function createLedger(options: { now?: () => Date } = {}): Ledger {
  const now = options.now ?? (() => new Date());
  const categoriesByUser = new Map<string, ExpenseCategory[]>();
  const investmentCategoriesByUser = new Map<string, InvestmentCategory[]>();
  const expensesByUser = new Map<string, Expense[]>();
  const investmentsByUser = new Map<string, Investment[]>();
  const incomesByUser = new Map<string, Income[]>();
  const recurrentByUser = new Map<string, StoredRecurrent[]>();
  const limitsByUser = new Map<string, Map<string, Map<string, number>>>();
  const targetsByUser = new Map<string, Map<string, Map<string, number>>>();
  const openingByUser = new Map<string, number>();
  const disabledByUser = new Map<string, Set<FeatureId>>();
  let nextId = 1;

  return {
    createExpenseCategory(user, input) {
      const owned = categoriesByUser.get(user.id) ?? [];
      const category = {
        id: String(nextId++),
        ...requireCategoryFields(owned, input),
        archived: false,
      };
      categoriesByUser.set(user.id, [...owned, category]);
      return category;
    },

    editExpenseCategory(user, id, input) {
      const owned = categoriesByUser.get(user.id) ?? [];
      const index = owned.findIndex((category) => category.id === id);
      if (index < 0) {
        throw new UnknownCategoryError();
      }
      const updated = {
        id,
        ...requireCategoryFields(owned.filter((category) => category.id !== id), {
          name: input.name,
          defaultLimit: input.defaultLimit ?? owned[index].defaultLimit,
        }),
        archived: owned[index].archived,
      };
      const next = owned.slice();
      next.splice(index, 1, updated);
      categoriesByUser.set(user.id, next);
      return updated;
    },

    createInvestmentCategory(user, input) {
      const owned = investmentCategoriesByUser.get(user.id) ?? [];
      const category = {
        id: String(nextId++),
        ...requireInvestmentCategoryFields(owned, input),
        archived: false,
      };
      investmentCategoriesByUser.set(user.id, [...owned, category]);
      return category;
    },

    editInvestmentCategory(user, id, input) {
      const owned = investmentCategoriesByUser.get(user.id) ?? [];
      const index = owned.findIndex((category) => category.id === id);
      if (index < 0) {
        throw new UnknownInvestmentCategoryError();
      }
      const updated = {
        id,
        ...requireInvestmentCategoryFields(
          owned.filter((category) => category.id !== id),
          {
            name: input.name,
            defaultTarget: input.defaultTarget ?? owned[index].defaultTarget,
          },
        ),
        archived: owned[index].archived,
      };
      const next = owned.slice();
      next.splice(index, 1, updated);
      investmentCategoriesByUser.set(user.id, next);
      return updated;
    },

    reorderCategories(user, kind, ids) {
      if (kind === "investment") {
        const owned = investmentCategoriesByUser.get(user.id) ?? [];
        investmentCategoriesByUser.set(
          user.id,
          reordered(owned, ids, UnknownInvestmentCategoryError),
        );
        return;
      }
      const owned = categoriesByUser.get(user.id) ?? [];
      categoriesByUser.set(user.id, reordered(owned, ids, UnknownCategoryError));
    },

    changeCategoryKind(user, id, kind) {
      const expenses = categoriesByUser.get(user.id) ?? [];
      const investments = investmentCategoriesByUser.get(user.id) ?? [];
      const source = kind === "investment" ? expenses : investments;
      const destination = kind === "investment" ? investments : expenses;
      const moving = source.find((category) => category.id === id);
      if (!moving) {
        if (destination.some((category) => category.id === id)) {
          return;
        }
        throw kind === "investment" ? new UnknownCategoryError() : new UnknownInvestmentCategoryError();
      }
      const cap = "defaultTarget" in moving ? moving.defaultTarget : moving.defaultLimit;
      requireUniqueName(
        destination,
        moving.name,
        kind === "investment" ? DuplicateInvestmentCategoryError : DuplicateCategoryError,
      );

      const others = <T extends { id: string }>(items: T[]) => items.filter((item) => item.id !== id);
      const elsewhere = <T extends { categoryId: string }>(items: T[]) =>
        items.filter((item) => item.categoryId !== id);
      const claimed = <T extends { categoryId: string }>(items: T[]) =>
        items.filter((item) => item.categoryId === id).map((item) => ({ ...item }));

      if (kind === "investment") {
        categoriesByUser.set(user.id, others(expenses));
        investmentCategoriesByUser.set(user.id, [
          ...investments,
          { id, name: moving.name, defaultTarget: cap, archived: moving.archived },
        ]);
        const owned = expensesByUser.get(user.id) ?? [];
        expensesByUser.set(user.id, elsewhere(owned));
        investmentsByUser.set(user.id, [
          ...(investmentsByUser.get(user.id) ?? []),
          ...claimed(owned),
        ]);
        moveMonthAmounts(limitsByUser, targetsByUser, user.id, id);
        return;
      }
      investmentCategoriesByUser.set(user.id, others(investments));
      categoriesByUser.set(user.id, [
        ...expenses,
        { id, name: moving.name, defaultLimit: cap, archived: moving.archived },
      ]);
      const owned = investmentsByUser.get(user.id) ?? [];
      investmentsByUser.set(user.id, elsewhere(owned));
      expensesByUser.set(user.id, [...(expensesByUser.get(user.id) ?? []), ...claimed(owned)]);
      moveMonthAmounts(targetsByUser, limitsByUser, user.id, id);
    },

    setCategoryArchived(user, id, archived) {
      const expenses = categoriesByUser.get(user.id) ?? [];
      const expenseIndex = expenses.findIndex((category) => category.id === id);
      if (expenseIndex >= 0) {
        const next = expenses.slice();
        next[expenseIndex] = { ...expenses[expenseIndex], archived };
        categoriesByUser.set(user.id, next);
        return;
      }
      const investments = investmentCategoriesByUser.get(user.id) ?? [];
      const investmentIndex = investments.findIndex((category) => category.id === id);
      if (investmentIndex < 0) {
        throw new UnknownCategoryError();
      }
      const next = investments.slice();
      next[investmentIndex] = { ...investments[investmentIndex], archived };
      investmentCategoriesByUser.set(user.id, next);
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

    addInvestment(user, input) {
      const investment = makeInvestment(investmentCategoriesByUser, user.id, String(nextId++), input);
      investmentsByUser.set(user.id, [...(investmentsByUser.get(user.id) ?? []), investment]);
      return investment;
    },

    editInvestment(user, id, input) {
      const owned = investmentsByUser.get(user.id) ?? [];
      const index = owned.findIndex((investment) => investment.id === id);
      if (index < 0) {
        throw new UnknownInvestmentError();
      }
      const updated = makeInvestment(investmentCategoriesByUser, user.id, id, input);
      const next = owned.slice();
      next.splice(index, 1, updated);
      investmentsByUser.set(user.id, next);
      return updated;
    },

    deleteInvestment(user, id) {
      const owned = investmentsByUser.get(user.id) ?? [];
      const index = owned.findIndex((investment) => investment.id === id);
      if (index < 0) {
        throw new UnknownInvestmentError();
      }
      const next = owned.slice();
      next.splice(index, 1);
      investmentsByUser.set(user.id, next);
    },

    addIncome(user, input) {
      const income = makeIncome(String(nextId++), input);
      incomesByUser.set(user.id, [...(incomesByUser.get(user.id) ?? []), income]);
      return income;
    },

    editIncome(user, id, input) {
      const owned = incomesByUser.get(user.id) ?? [];
      const index = owned.findIndex((income) => income.id === id);
      if (index < 0) {
        throw new UnknownIncomeError();
      }
      const updated = makeIncome(id, input);
      const next = owned.slice();
      next.splice(index, 1, updated);
      incomesByUser.set(user.id, next);
      return updated;
    },

    deleteIncome(user, id) {
      const owned = incomesByUser.get(user.id) ?? [];
      const index = owned.findIndex((income) => income.id === id);
      if (index < 0) {
        throw new UnknownIncomeError();
      }
      const next = owned.slice();
      next.splice(index, 1);
      incomesByUser.set(user.id, next);
    },

    setRecurrentIncome(user, input) {
      const amount = requireAmount(input.amount);
      const description = input.description;
      const current = monthInTimezone(now(), user.timezone);
      const segments = (recurrentByUser.get(user.id) ?? []).map((segment) => ({ ...segment }));
      const open = segments.find((segment) => !segment.end);
      if (open && sameMonth(open.start, current)) {
        open.amount = amount;
        open.description = description;
      } else {
        if (open) {
          open.end = current;
        }
        segments.push({ amount, description, start: current });
      }
      recurrentByUser.set(user.id, segments);
      return { amount, description };
    },

    clearRecurrentIncome(user) {
      const segments = (recurrentByUser.get(user.id) ?? []).map((segment) => ({ ...segment }));
      const open = segments.find((segment) => !segment.end);
      if (open) {
        open.end = monthInTimezone(now(), user.timezone);
        recurrentByUser.set(user.id, segments);
      }
    },

    setMonthLimit(user, categoryId, limit, month) {
      requireCategory(categoriesByUser, user.id, categoryId);
      const viewed = month ?? monthInTimezone(now(), user.timezone);
      const categories = categoriesByUser.get(user.id) ?? [];
      ensureMonthLimits(limitsByUser, user.id, viewed, categories);
      monthAmounts(limitsByUser, user.id, viewed).set(categoryId, requireLimit(limit));
    },

    setMonthTarget(user, categoryId, target, month) {
      requireInvestmentCategory(investmentCategoriesByUser, user.id, categoryId);
      const viewed = month ?? monthInTimezone(now(), user.timezone);
      const categories = investmentCategoriesByUser.get(user.id) ?? [];
      ensureMonthTargets(targetsByUser, user.id, viewed, categories);
      monthAmounts(targetsByUser, user.id, viewed).set(categoryId, requireTarget(target));
    },

    setOpening(user, opening) {
      openingByUser.set(user.id, requireOpening(opening));
    },

    setFeature(user, id, enabled) {
      requireFeature(id);
      const disabled = new Set(disabledByUser.get(user.id) ?? []);
      if (enabled) {
        disabled.delete(id);
      } else {
        disabled.add(id);
      }
      disabledByUser.set(user.id, disabled);
    },

    snapshot(user, month) {
      const current = monthInTimezone(now(), user.timezone);
      const viewed = month ?? current;
      const disabled = disabledByUser.get(user.id) ?? new Set<FeatureId>();
      const ownedCategories = categoriesByUser.get(user.id) ?? [];
      const ownedInvestmentCategories = featureOn(disabled, "investments")
        ? (investmentCategoriesByUser.get(user.id) ?? [])
        : [];
      const allExpenses = expensesByUser.get(user.id) ?? [];
      const allInvestments = investmentsByUser.get(user.id) ?? [];
      const allIncomes = incomesByUser.get(user.id) ?? [];
      const segments = recurrentByUser.get(user.id) ?? [];
      const openRecurrent = segments.find((segment) => !segment.end) ?? null;
      const recurrentFeatureOn = featureOn(disabled, "recurrentIncome");
      const applyRecurrent = featureOn(disabled, "income") && recurrentFeatureOn;
      const expenses = allExpenses.filter((expense) => inMonth(expense.date, viewed));
      const investments = featureOn(disabled, "investments")
        ? allInvestments.filter((investment) => inMonth(investment.date, viewed))
        : [];
      const scheduled = applyRecurrent ? scheduledIncome(segments, viewed) : [];
      const incomes = featureOn(disabled, "income")
        ? [...scheduled, ...allIncomes.filter((income) => inMonth(income.date, viewed))]
        : [];
      const remainder = monthRemainder(incomes, expenses, investments);
      const priorIncomes = [
        ...(applyRecurrent ? priorScheduledIncome(segments, viewed) : []),
        ...allIncomes.filter((income) => beforeMonth(income.date, viewed)),
      ];
      const priorExpenses = allExpenses.filter((expense) => beforeMonth(expense.date, viewed));
      const priorInvestments = allInvestments.filter((investment) =>
        beforeMonth(investment.date, viewed),
      );
      const priorToCurrent = [
        ...(applyRecurrent ? priorScheduledIncome(segments, current) : []),
        ...allIncomes.filter((income) => beforeMonth(income.date, current)),
        ...allExpenses.filter((expense) => beforeMonth(expense.date, current)),
        ...allInvestments.filter((investment) => beforeMonth(investment.date, current)),
      ];
      const opening =
        (openingByUser.get(user.id) ?? 0) +
        monthRemainder(
          featureOn(disabled, "income") ? priorIncomes : [],
          priorExpenses,
          featureOn(disabled, "investments") ? priorInvestments : [],
        );
      // An archived Category stays on a Month it has Transactions in, so that Month still reads
      // the way it did. It leaves the Months it is empty in, which is every Month from now on.
      const categories = ownedCategories.filter(
        (category) =>
          !category.archived ||
          expenses.some((expense) => expense.categoryId === category.id),
      );
      const investmentCategories = ownedInvestmentCategories.filter(
        (category) =>
          !category.archived ||
          investments.some((investment) => investment.categoryId === category.id),
      );
      return {
        month: viewed,
        categories,
        investmentCategories,
        archivedCategories: ownedCategories.filter((category) => category.archived),
        archivedInvestmentCategories: ownedInvestmentCategories.filter(
          (category) => category.archived,
        ),
        expenses,
        investments,
        incomes,
        recurrentIncome:
          recurrentFeatureOn && openRecurrent
            ? { amount: openRecurrent.amount, description: openRecurrent.description }
            : null,
        opening,
        remainder,
        closing: opening + remainder,
        canSetOpening: featureOn(disabled, "cash") && priorToCurrent.length === 0,
        openingSet: openingByUser.has(user.id),
        limits: featureOn(disabled, "limits")
          ? ensureMonthLimits(limitsByUser, user.id, viewed, categories).map((entry) => {
              const spent = expenses
                .filter((expense) => expense.categoryId === entry.categoryId)
                .reduce((sum, expense) => sum + expense.amount, 0);
              return { ...entry, spent, overspend: spent > entry.limit };
            })
          : [],
        targets: ensureMonthTargets(targetsByUser, user.id, viewed, investmentCategories).map(
          (entry) => {
            const invested = investments
              .filter((investment) => investment.categoryId === entry.categoryId)
              .reduce((sum, investment) => sum + investment.amount, 0);
            return {
              ...entry,
              invested,
              success: entry.target > 0 && invested >= entry.target,
            };
          },
        ),
        features: featureCatalog(disabled),
      };
    },

    exportBooks(user) {
      return {
        categories: cloneList(categoriesByUser.get(user.id)),
        investmentCategories: cloneList(investmentCategoriesByUser.get(user.id)),
        expenses: cloneList(expensesByUser.get(user.id)),
        investments: cloneList(investmentsByUser.get(user.id)),
        incomes: cloneList(incomesByUser.get(user.id)),
        recurrent: cloneList(recurrentByUser.get(user.id)),
        limits: dumpMonthAmounts(limitsByUser, user.id),
        targets: dumpMonthAmounts(targetsByUser, user.id),
        opening: openingByUser.get(user.id),
        disabledFeatures: [...(disabledByUser.get(user.id) ?? [])],
      };
    },

    importBooks(user, books) {
      categoriesByUser.set(user.id, cloneCategories(books.categories));
      investmentCategoriesByUser.set(user.id, cloneInvestmentCategories(books.investmentCategories));
      expensesByUser.set(user.id, cloneList(books.expenses));
      investmentsByUser.set(user.id, cloneList(books.investments));
      incomesByUser.set(user.id, cloneList(books.incomes));
      recurrentByUser.set(user.id, cloneList(books.recurrent));
      loadMonthAmounts(limitsByUser, user.id, books.limits);
      loadMonthAmounts(targetsByUser, user.id, books.targets);
      if (books.opening === undefined) {
        openingByUser.delete(user.id);
      } else {
        openingByUser.set(user.id, books.opening);
      }
      disabledByUser.set(user.id, new Set(books.disabledFeatures));
      nextId = Math.max(
        nextId,
        nextIdAfter(books.categories),
        nextIdAfter(books.investmentCategories),
        nextIdAfter(books.expenses),
        nextIdAfter(books.investments),
        nextIdAfter(books.incomes),
      );
    },
  };
}

const FEATURES: { id: FeatureId; name: string }[] = [
  { id: "limits", name: "Limits" },
  { id: "income", name: "Income" },
  { id: "investments", name: "Investments" },
  { id: "cash", name: "Cash" },
  { id: "recurrentIncome", name: "Recurrent Income" },
];

function featureCatalog(disabled: ReadonlySet<FeatureId> = new Set()): Feature[] {
  return FEATURES.map((feature) => ({
    ...feature,
    enabled: featureOn(disabled, feature.id),
  }));
}

function featureOn(disabled: ReadonlySet<FeatureId>, id: FeatureId): boolean {
  return !disabled.has(id);
}

function requireFeature(id: string): asserts id is FeatureId {
  if (!FEATURES.some((feature) => feature.id === id)) {
    throw new UnknownFeatureError();
  }
}

function monthKey(month: Month): string {
  return `${month.year}-${String(month.month).padStart(2, "0")}`;
}

function cloneList<T extends object>(items: readonly T[] | undefined): T[] {
  return (items ?? []).map((item) => ({ ...item }));
}

function cloneCategories(items: readonly ExpenseCategory[] | undefined): ExpenseCategory[] {
  return (items ?? []).map((item) => ({ ...item, archived: item.archived === true }));
}

function cloneInvestmentCategories(
  items: readonly InvestmentCategory[] | undefined,
): InvestmentCategory[] {
  return (items ?? []).map((item) => ({ ...item, archived: item.archived === true }));
}

function dumpMonthAmounts(
  amountsByUser: Map<string, Map<string, Map<string, number>>>,
  userId: string,
): MonthAmount[] {
  const dumped: MonthAmount[] = [];
  for (const [key, byCategory] of amountsByUser.get(userId) ?? []) {
    const [year, month] = key.split("-").map(Number);
    for (const [categoryId, amount] of byCategory) {
      dumped.push({ month: { year, month }, categoryId, amount });
    }
  }
  return dumped;
}

function loadMonthAmounts(
  amountsByUser: Map<string, Map<string, Map<string, number>>>,
  userId: string,
  amounts: MonthAmount[],
): void {
  const byUser = new Map<string, Map<string, number>>();
  for (const entry of amounts) {
    const key = monthKey(entry.month);
    const byCategory = byUser.get(key) ?? new Map<string, number>();
    byCategory.set(entry.categoryId, entry.amount);
    byUser.set(key, byCategory);
  }
  amountsByUser.set(userId, byUser);
}

function nextIdAfter(items: { id: string }[]): number {
  let next = 1;
  for (const item of items) {
    const id = Number(item.id);
    if (Number.isInteger(id) && id >= next) {
      next = id + 1;
    }
  }
  return next;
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

function moveMonthAmounts(
  from: Map<string, Map<string, Map<string, number>>>,
  to: Map<string, Map<string, Map<string, number>>>,
  userId: string,
  categoryId: string,
): void {
  for (const [key, byCategory] of from.get(userId) ?? []) {
    if (!byCategory.has(categoryId)) {
      continue;
    }
    const [year, month] = key.split("-").map(Number);
    monthAmounts(to, userId, { year, month }).set(categoryId, byCategory.get(categoryId)!);
    byCategory.delete(categoryId);
  }
}

function monthAmounts(
  amountsByUser: Map<string, Map<string, Map<string, number>>>,
  userId: string,
  month: Month,
): Map<string, number> {
  const byUser = amountsByUser.get(userId) ?? new Map<string, Map<string, number>>();
  const byMonth = byUser.get(monthKey(month)) ?? new Map<string, number>();
  byUser.set(monthKey(month), byMonth);
  amountsByUser.set(userId, byUser);
  return byMonth;
}

function ensureMonthLimits(
  limitsByUser: Map<string, Map<string, Map<string, number>>>,
  userId: string,
  month: Month,
  categories: ExpenseCategory[],
): Pick<MonthLimit, "categoryId" | "limit">[] {
  const byMonth = monthAmounts(limitsByUser, userId, month);
  for (const category of categories) {
    if (!byMonth.has(category.id)) {
      byMonth.set(category.id, category.defaultLimit);
    }
  }
  return categories.map((category) => ({
    categoryId: category.id,
    limit: byMonth.get(category.id) ?? category.defaultLimit,
  }));
}

function ensureMonthTargets(
  targetsByUser: Map<string, Map<string, Map<string, number>>>,
  userId: string,
  month: Month,
  categories: InvestmentCategory[],
): Pick<MonthTarget, "categoryId" | "target">[] {
  const byMonth = monthAmounts(targetsByUser, userId, month);
  for (const category of categories) {
    if (!byMonth.has(category.id)) {
      byMonth.set(category.id, category.defaultTarget);
    }
  }
  return categories.map((category) => ({
    categoryId: category.id,
    target: byMonth.get(category.id) ?? category.defaultTarget,
  }));
}

function makeExpense(
  categoriesByUser: Map<string, ExpenseCategory[]>,
  userId: string,
  id: string,
  input: { categoryId: string; amount: number; date: string; description: string },
): Expense {
  requireCategory(categoriesByUser, userId, input.categoryId);
  return {
    id,
    categoryId: input.categoryId,
    amount: requireAmount(input.amount),
    date: input.date,
    description: input.description,
  };
}

function makeIncome(
  id: string,
  input: { amount: number; date: string; description: string },
): Income {
  return {
    id,
    amount: requireAmount(input.amount),
    date: input.date,
    description: input.description,
  };
}

function incomeFromRecurrent(recurrent: RecurrentIncome, month: Month): Income {
  return {
    id: `recurrent:${monthKey(month)}`,
    amount: recurrent.amount,
    date: `${monthKey(month)}-01`,
    description: recurrent.description,
  };
}

type StoredRecurrent = RecurrentIncome & { start: Month; end?: Month };

function sameMonth(left: Month, right: Month): boolean {
  return left.year === right.year && left.month === right.month;
}

function monthOnOrAfter(month: Month, start: Month): boolean {
  return month.year > start.year || (month.year === start.year && month.month >= start.month);
}

function coversMonth(segment: StoredRecurrent, month: Month): boolean {
  return monthOnOrAfter(month, segment.start) && (!segment.end || !monthOnOrAfter(month, segment.end));
}

function scheduledIncome(segments: StoredRecurrent[], month: Month): Income[] {
  const segment = segments.find((entry) => coversMonth(entry, month));
  return segment ? [incomeFromRecurrent(segment, month)] : [];
}

function priorScheduledIncome(segments: StoredRecurrent[], month: Month): Income[] {
  const starts = segments.map((segment) => segment.start);
  if (starts.length === 0) {
    return [];
  }
  const earliest = starts.reduce((min, start) => (monthOnOrAfter(start, min) ? min : start));
  return monthsBefore(earliest, month).flatMap((entry) => scheduledIncome(segments, entry));
}

function monthsBefore(start: Month, month: Month): Month[] {
  const months: Month[] = [];
  let year = start.year;
  let monthNumber = start.month;
  while (year < month.year || (year === month.year && monthNumber < month.month)) {
    months.push({ year, month: monthNumber });
    monthNumber += 1;
    if (monthNumber > 12) {
      monthNumber = 1;
      year += 1;
    }
  }
  return months;
}

function makeInvestment(
  categoriesByUser: Map<string, InvestmentCategory[]>,
  userId: string,
  id: string,
  input: { categoryId: string; amount: number; date: string; description: string },
): Investment {
  requireInvestmentCategory(categoriesByUser, userId, input.categoryId);
  return {
    id,
    categoryId: input.categoryId,
    amount: requireAmount(input.amount),
    date: input.date,
    description: input.description,
  };
}

function requireInvestmentCategory(
  categoriesByUser: Map<string, InvestmentCategory[]>,
  userId: string,
  categoryId: string,
): void {
  if (!(categoriesByUser.get(userId) ?? []).some((category) => category.id === categoryId)) {
    throw new UnknownInvestmentCategoryError();
  }
}

function requireInvestmentCategoryFields(
  siblings: InvestmentCategory[],
  input: InvestmentCategoryInput,
): { name: string; defaultTarget: number } {
  const name = requireName(input.name);
  requireUniqueName(siblings, name, DuplicateInvestmentCategoryError);
  return { name, defaultTarget: requireTarget(input.defaultTarget ?? 0) };
}

function requireAmount(amount: number): number {
  if (!(amount > 0) || !Number.isFinite(amount)) {
    throw new InvalidAmountError();
  }
  return amount;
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

function requireCategoryFields(
  siblings: ExpenseCategory[],
  input: CategoryInput,
): { name: string; defaultLimit: number } {
  const name = requireName(input.name);
  requireUniqueName(siblings, name, DuplicateCategoryError);
  return { name, defaultLimit: requireLimit(input.defaultLimit ?? 0) };
}

function requireLimit(value: number): number {
  if (!(value >= 0) || !Number.isFinite(value)) {
    throw new InvalidLimitError();
  }
  return value;
}

function requireTarget(value: number): number {
  if (!(value >= 0) || !Number.isFinite(value)) {
    throw new InvalidTargetError();
  }
  return value;
}

function requireOpening(value: number): number {
  if (!(value >= 0) || !Number.isFinite(value)) {
    throw new InvalidOpeningError();
  }
  return value;
}

function requireName(value: string): string {
  const name = value.trim();
  if (!name) {
    throw new InvalidNameError();
  }
  return name;
}

function requireUniqueName(
  owned: { name: string }[],
  name: string,
  DuplicateError: new () => Error,
): void {
  if (owned.some((category) => category.name.toLowerCase() === name.toLowerCase())) {
    throw new DuplicateError();
  }
}

function inMonth(date: string, month: Month): boolean {
  const [year, monthNumber] = date.split("-").map(Number);
  return year === month.year && monthNumber === month.month;
}

function beforeMonth(date: string, month: Month): boolean {
  const [year, monthNumber] = date.split("-").map(Number);
  return year < month.year || (year === month.year && monthNumber < month.month);
}

function monthRemainder(
  incomes: { amount: number }[],
  expenses: { amount: number }[],
  investments: { amount: number }[],
): number {
  const total = (items: { amount: number }[]) =>
    items.reduce((sum, item) => sum + item.amount, 0);
  return total(incomes) - total(expenses) - total(investments);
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
