import type { Books } from "./books.ts";
import { UnknownInvestmentCategoryError } from "./categories.ts";
import { requireAmount } from "./expenses.ts";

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

export class UnknownInvestmentError extends Error {
  constructor() {
    super("unknown investment");
    this.name = "UnknownInvestmentError";
  }
}

export function investmentFrom(
  id: string,
  input: InvestmentInput,
  categoryKnown: boolean,
): Investment {
  if (!categoryKnown) {
    throw new UnknownInvestmentCategoryError();
  }
  return {
    id,
    categoryId: input.categoryId,
    amount: requireAmount(input.amount),
    date: input.date,
    description: input.description,
  };
}

export function addInvestment(
  books: Books,
  id: string,
  input: InvestmentInput,
): { books: Books; investment: Investment } {
  const investment = investmentFrom(
    id,
    input,
    books.investmentCategories.some((category) => category.id === input.categoryId),
  );
  return {
    books: { ...books, investments: [...books.investments, investment] },
    investment,
  };
}

export function editInvestment(
  books: Books,
  id: string,
  input: InvestmentInput,
): { books: Books; investment: Investment } {
  const index = books.investments.findIndex(
    (investment) => investment.id === id,
  );
  if (index < 0) {
    throw new UnknownInvestmentError();
  }
  const investment = investmentFrom(
    id,
    input,
    books.investmentCategories.some((category) => category.id === input.categoryId),
  );
  const investments = books.investments.slice();
  investments[index] = investment;
  return { books: { ...books, investments }, investment };
}

export function deleteInvestment(books: Books, id: string): Books {
  const index = books.investments.findIndex(
    (investment) => investment.id === id,
  );
  if (index < 0) {
    throw new UnknownInvestmentError();
  }
  const investments = books.investments.slice();
  investments.splice(index, 1);
  return { ...books, investments };
}

