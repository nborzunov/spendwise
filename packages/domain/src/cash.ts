import type { Books } from "./books.ts";

export class InvalidOpeningError extends Error {
  constructor() {
    super("opening must not be negative");
    this.name = "InvalidOpeningError";
  }
}

export function requireOpening(value: number): number {
  if (!(value >= 0) || !Number.isFinite(value)) {
    throw new InvalidOpeningError();
  }
  return value;
}

export function openingFrom(opening: number): number {
  return requireOpening(opening);
}

export function setOpening(books: Books, opening: number): Books {
  return { ...books, opening: openingFrom(opening) };
}

export function monthRemainder(
  incomes: readonly { amount: number }[],
  expenses: readonly { amount: number }[],
  investments: readonly { amount: number }[],
): number {
  const total = (items: readonly { amount: number }[]) =>
    items.reduce((sum, item) => sum + item.amount, 0);
  return total(incomes) - total(expenses) - total(investments);
}

export function openingCash(
  stored: number | undefined,
  priorIncomes: readonly { amount: number }[],
  priorExpenses: readonly { amount: number }[],
  priorInvestments: readonly { amount: number }[],
): number {
  return (
    (stored ?? 0) +
    monthRemainder(priorIncomes, priorExpenses, priorInvestments)
  );
}

export function closing(opening: number, remainder: number): number {
  return opening + remainder;
}

export function canSetOpening(
  cashOn: boolean,
  earlierTransactions: number,
): boolean {
  return cashOn && earlierTransactions === 0;
}
