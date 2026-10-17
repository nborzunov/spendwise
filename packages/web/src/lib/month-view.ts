import { composeMonthView, monthInTimezone, type ComposedMonth } from "@finance-tracker/domain";

/** Client alias for domain ComposedMonth. Not an API contract. */
export type MonthView = ComposedMonth;
export { composeMonthView };

/** Placeholder until network or IndexedDB hydrate the Month. */
export function emptyMonthView(timezone: string): MonthView {
  const month = monthInTimezone(new Date(), timezone);
  return {
    month,
    categories: [],
    investmentCategories: [],
    archivedCategories: [],
    archivedInvestmentCategories: [],
    expenses: [],
    investments: [],
    incomes: [],
    recurrentIncome: null,
    opening: 0,
    remainder: 0,
    closing: 0,
    canSetOpening: false,
    openingSet: false,
    limits: [],
    targets: [],
    features: [],
  };
}
