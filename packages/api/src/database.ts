import type {
  Books,
  Expense,
  ExpenseCategory,
  FeatureId,
  Income,
  Investment,
  InvestmentCategory,
  Month,
  MonthAmount,
  RecurrentIncome,
  RecurrentSegment,
} from "@finance-tracker/domain";

export type IdempotencyRecord = {
  rowId: string | null;
  kind: string | null;
};

export type IdempotencyStore = {
  find(userId: string, key: string): Promise<IdempotencyRecord | undefined>;
  save(userId: string, key: string, kind: string, rowId: string | null): Promise<void>;
};

export type IdStore = {
  next(userId: string): Promise<string>;
};

export type ExpenseStore = {
  categoryExists(userId: string, categoryId: string): Promise<boolean>;
  find(userId: string, id: string): Promise<Expense | undefined>;
  listForCategory(userId: string, categoryId: string): Promise<Expense[]>;
  insert(userId: string, expense: Expense): Promise<void>;
  update(userId: string, expense: Expense): Promise<void>;
  remove(userId: string, id: string): Promise<void>;
};

export type IncomeStore = {
  find(userId: string, id: string): Promise<Income | undefined>;
  insert(userId: string, income: Income): Promise<void>;
  update(userId: string, income: Income): Promise<void>;
  remove(userId: string, id: string): Promise<void>;
};

export type RecurrentStore = {
  load(userId: string): Promise<RecurrentSegment[]>;
  save(userId: string, segments: RecurrentSegment[]): Promise<void>;
};

export type InvestmentStore = {
  categoryExists(userId: string, categoryId: string): Promise<boolean>;
  find(userId: string, id: string): Promise<Investment | undefined>;
  listForCategory(userId: string, categoryId: string): Promise<Investment[]>;
  insert(userId: string, investment: Investment): Promise<void>;
  update(userId: string, investment: Investment): Promise<void>;
  remove(userId: string, id: string): Promise<void>;
};

export type CategoryStore = {
  listExpense(userId: string): Promise<ExpenseCategory[]>;
  listInvestment(userId: string): Promise<InvestmentCategory[]>;
  upsertExpense(userId: string, category: ExpenseCategory): Promise<void>;
  upsertInvestment(userId: string, category: InvestmentCategory): Promise<void>;
  replaceExpense(userId: string, categories: ExpenseCategory[]): Promise<void>;
  replaceInvestment(userId: string, categories: InvestmentCategory[]): Promise<void>;
  removeExpense(userId: string, id: string): Promise<void>;
  removeInvestment(userId: string, id: string): Promise<void>;
};

export type BooksSnapshotStore = {
  load(userId: string): Promise<Books>;
};

export type LimitsStore = {
  listLimits(userId: string): Promise<MonthAmount[]>;
  listTargets(userId: string): Promise<MonthAmount[]>;
  listLimitsForCategory(userId: string, categoryId: string): Promise<MonthAmount[]>;
  listTargetsForCategory(userId: string, categoryId: string): Promise<MonthAmount[]>;
  upsertLimit(userId: string, entry: MonthAmount): Promise<void>;
  upsertTarget(userId: string, entry: MonthAmount): Promise<void>;
  removeLimitsForCategory(userId: string, categoryId: string): Promise<void>;
  removeTargetsForCategory(userId: string, categoryId: string): Promise<void>;
};

export type CashStore = {
  saveOpening(userId: string, opening: number): Promise<void>;
};

export type FeatureStore = {
  loadDisabled(userId: string): Promise<FeatureId[]>;
  saveDisabled(userId: string, disabled: FeatureId[]): Promise<void>;
};

export type Tx = {
  expenses: ExpenseStore;
  incomes: IncomeStore;
  recurrent: RecurrentStore;
  investments: InvestmentStore;
  categories: CategoryStore;
  snapshot: BooksSnapshotStore;
  limits: LimitsStore;
  cash: CashStore;
  features: FeatureStore;
  idempotency: IdempotencyStore;
  ids: IdStore;
};

export type Database = {
  transaction<T>(run: (tx: Tx) => Promise<T>): Promise<T>;
};

export type { Month, RecurrentIncome };
