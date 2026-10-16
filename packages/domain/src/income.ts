import type { Books } from "./books.ts";
import { requireAmount } from "./expenses.ts";
import {
  type Month,
  monthKey,
  monthOnOrAfter,
  monthsBefore,
  sameMonth,
} from "./month.ts";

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

export class UnknownIncomeError extends Error {
  constructor() {
    super("unknown income");
    this.name = "UnknownIncomeError";
  }
}

export function incomeFrom(id: string, input: IncomeInput): Income {
  return {
    id,
    amount: requireAmount(input.amount),
    date: input.date,
    description: input.description,
  };
}

export function addIncome(
  books: Books,
  id: string,
  input: IncomeInput,
): { books: Books; income: Income } {
  const income = incomeFrom(id, input);
  return { books: { ...books, incomes: [...books.incomes, income] }, income };
}

export function editIncome(
  books: Books,
  id: string,
  input: IncomeInput,
): { books: Books; income: Income } {
  const index = books.incomes.findIndex((income) => income.id === id);
  if (index < 0) {
    throw new UnknownIncomeError();
  }
  const income = incomeFrom(id, input);
  const incomes = books.incomes.slice();
  incomes[index] = income;
  return { books: { ...books, incomes }, income };
}

export function deleteIncome(books: Books, id: string): Books {
  const index = books.incomes.findIndex((income) => income.id === id);
  if (index < 0) {
    throw new UnknownIncomeError();
  }
  const incomes = books.incomes.slice();
  incomes.splice(index, 1);
  return { ...books, incomes };
}

export function setRecurrentSegments(
  segments: readonly RecurrentSegment[],
  input: { amount: number; description: string },
  current: Month,
): { segments: RecurrentSegment[]; income: RecurrentIncome } {
  const amount = requireAmount(input.amount);
  const description = input.description;
  const next = segments.map((segment) => ({ ...segment }));
  const open = next.find((segment) => !segment.end);
  if (open && sameMonth(open.start, current)) {
    open.amount = amount;
    open.description = description;
  } else {
    if (open) {
      open.end = current;
    }
    next.push({ amount, description, start: current });
  }
  return { segments: next, income: { amount, description } };
}

export function clearRecurrentSegments(
  segments: readonly RecurrentSegment[],
  current: Month,
): RecurrentSegment[] {
  const next = segments.map((segment) => ({ ...segment }));
  const open = next.find((segment) => !segment.end);
  if (!open) {
    return next;
  }
  open.end = current;
  return next;
}

export function setRecurrentIncome(
  books: Books,
  input: { amount: number; description: string },
  current: Month,
): { books: Books; income: RecurrentIncome } {
  const set = setRecurrentSegments(books.recurrent, input, current);
  return { books: { ...books, recurrent: set.segments }, income: set.income };
}

export function clearRecurrentIncome(books: Books, current: Month): Books {
  return { ...books, recurrent: clearRecurrentSegments(books.recurrent, current) };
}

export function openRecurrent(
  segments: readonly RecurrentSegment[],
): RecurrentIncome | null {
  const open = segments.find((segment) => !segment.end);
  return open ? { amount: open.amount, description: open.description } : null;
}

export function scheduledIncome(
  segments: readonly RecurrentSegment[],
  month: Month,
): Income[] {
  const segment = segments.find((entry) => coversMonth(entry, month));
  return segment ? [incomeFromRecurrent(segment, month)] : [];
}

export function priorScheduledIncome(
  segments: readonly RecurrentSegment[],
  month: Month,
): Income[] {
  const starts = segments.map((segment) => segment.start);
  if (starts.length === 0) {
    return [];
  }
  const earliest = starts.reduce((min, start) =>
    monthOnOrAfter(start, min) ? min : start,
  );
  return monthsBefore(earliest, month).flatMap((entry) =>
    scheduledIncome(segments, entry),
  );
}

function incomeFromRecurrent(recurrent: RecurrentIncome, month: Month): Income {
  return {
    id: `recurrent:${monthKey(month)}`,
    amount: recurrent.amount,
    date: `${monthKey(month)}-01`,
    description: recurrent.description,
  };
}

function coversMonth(segment: RecurrentSegment, month: Month): boolean {
  return (
    monthOnOrAfter(month, segment.start) &&
    (!segment.end || !monthOnOrAfter(month, segment.end))
  );
}
