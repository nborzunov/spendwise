import type { Month } from "./month.ts";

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

export type CategoryKind = "expense" | "investment";

export type CategoryInput = {
  name: string;
  defaultLimit?: number;
};

export type InvestmentCategoryInput = {
  name: string;
  defaultTarget?: number;
};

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

export type RecurrentSegment = RecurrentIncome & { start: Month; end?: Month };

export type IncomeInput = {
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

export type InvestmentInput = {
  categoryId: string;
  amount: number;
  date: string;
  description: string;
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

export type MonthAmount = {
  month: Month;
  categoryId: string;
  amount: number;
};

export type FeatureId =
  | "limits"
  | "income"
  | "investments"
  | "cash"
  | "recurrentIncome";

export type Feature = {
  id: FeatureId;
  name: string;
  enabled: boolean;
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
