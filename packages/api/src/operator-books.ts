import type { Ledger, User } from "@finance-tracker/domain";

export type OperatorBooks = {
  expenseCategories?: { name: string; defaultLimit?: number }[];
  investmentCategories?: { name: string; defaultTarget?: number }[];
  expenses?: { categoryName: string; amount: number; date: string; description: string }[];
  investments?: { categoryName: string; amount: number; date: string; description: string }[];
  incomes?: { amount: number; date: string; description: string }[];
  recurrentIncome?: { amount: number; description: string } | null;
  opening?: number;
};

export function copyOperatorBooks(ledger: Ledger, user: User, books: OperatorBooks): void {
  const expenseIds = new Map<string, string>();
  for (const category of books.expenseCategories ?? []) {
    const created = ledger.createExpenseCategory(user, category);
    expenseIds.set(category.name.toLowerCase(), created.id);
  }
  const investmentIds = new Map<string, string>();
  for (const category of books.investmentCategories ?? []) {
    const created = ledger.createInvestmentCategory(user, category);
    investmentIds.set(category.name.toLowerCase(), created.id);
  }
  for (const expense of books.expenses ?? []) {
    const categoryId = expenseIds.get(expense.categoryName.toLowerCase());
    if (!categoryId) {
      continue;
    }
    ledger.addExpense(user, {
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
    ledger.addInvestment(user, {
      categoryId,
      amount: investment.amount,
      date: investment.date,
      description: investment.description,
    });
  }
  const current = ledger.snapshot(user).month;
  for (const income of books.incomes ?? []) {
    if (books.recurrentIncome && !beforeMonth(income.date, current)) {
      continue;
    }
    ledger.addIncome(user, income);
  }
  if (books.recurrentIncome) {
    ledger.setRecurrentIncome(user, books.recurrentIncome);
  }
  if (books.opening !== undefined) {
    ledger.setOpening(user, books.opening);
  }
}

function beforeMonth(date: string, month: { year: number; month: number }): boolean {
  const [year, monthNumber] = date.split("-").map(Number);
  return year < month.year || (year === month.year && monthNumber < month.month);
}
