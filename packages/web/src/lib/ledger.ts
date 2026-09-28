import type {
  Expense,
  FeatureId,
  Income,
  Investment,
  LedgerSnapshot,
} from "@finance-tracker/domain";
import type { Kind } from "./format";

export type Page = "month" | "transactions" | "settings" | "category" | "version";

export type Overlay =
  | "add"
  | "edit"
  | "edit-category"
  | "opening"
  | "new-expense-cat"
  | "new-investment-cat"
  | "recurrent"
  | null;

export type Pick =
  | { kind: "expense"; id: string }
  | { kind: "investment"; id: string }
  | { kind: "income" };

export type EditTarget = { kind: Kind; id: string };

export type TxRow = {
  id: string;
  kind: Kind;
  categoryId: string;
  date: string;
  description: string;
  amount: number;
  mark: string;
};

export function liveCategories<T extends { archived?: boolean }>(categories: readonly T[]): T[] {
  return categories.filter((category) => !category.archived);
}

export function pickerWithCurrent<T extends { id: string; archived?: boolean }>(
  categories: readonly T[],
  currentId: string,
): T[] {
  const current = categories.find((category) => category.id === currentId && category.archived);
  return current ? [...liveCategories(categories), current] : liveCategories(categories);
}

export function hiddenArchived<T extends { id: string; archived?: boolean }>(
  visible: readonly T[],
  archived: readonly T[] | undefined,
): T[] {
  return (archived ?? []).filter(
    (category) => category.archived && !visible.some((entry) => entry.id === category.id),
  );
}

export function featureOn(snapshot: LedgerSnapshot, id: FeatureId): boolean {
  return snapshot.features.find((feature) => feature.id === id)?.enabled !== false;
}

export function spentIn(snapshot: LedgerSnapshot, categoryId: string): number {
  return snapshot.expenses
    .filter((expense) => expense.categoryId === categoryId)
    .reduce((sum, expense) => sum + expense.amount, 0);
}

export function investedIn(snapshot: LedgerSnapshot, categoryId: string): number {
  return snapshot.investments
    .filter((investment) => investment.categoryId === categoryId)
    .reduce((sum, investment) => sum + investment.amount, 0);
}

export function categoryName(categories: { id: string; name: string }[], id: string): string {
  return categories.find((category) => category.id === id)?.name ?? "Category";
}

export function pickEquals(left: Pick | null, right: Pick): boolean {
  if (!left || left.kind !== right.kind) {
    return false;
  }
  if (left.kind === "income" || right.kind === "income") {
    return true;
  }
  return left.id === right.id;
}

export function categoryPick(id: string, kind: "expense" | "investment"): Pick {
  return kind === "investment" ? { kind: "investment", id } : { kind: "expense", id };
}

function toRow(kind: Kind, item: Expense | Investment | Income, mark: string): TxRow {
  return {
    id: item.id,
    kind,
    categoryId: "categoryId" in item ? item.categoryId : "",
    date: item.date,
    description: item.description,
    amount: item.amount,
    mark,
  };
}

export function visibleTx(snapshot: LedgerSnapshot): TxRow[] {
  return [
    ...snapshot.expenses.map((expense) =>
      toRow("expense", expense, categoryName(snapshot.categories, expense.categoryId)),
    ),
    ...snapshot.investments.map((investment) =>
      toRow(
        "investment",
        investment,
        categoryName(snapshot.investmentCategories, investment.categoryId),
      ),
    ),
    ...snapshot.incomes.map((income) => toRow("income", income, "Income")),
  ];
}

export function monthLedgerRows(snapshot: LedgerSnapshot): TxRow[] {
  return visibleTx(snapshot).sort(
    (left, right) => right.date.localeCompare(left.date) || right.id.localeCompare(left.id),
  );
}
