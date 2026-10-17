// @vitest-environment jsdom

import type { Expense, Feature, User } from "@finance-tracker/domain";
import type { MonthView } from "../../lib/month-view";
import { screen } from "@testing-library/svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { queryKeys } from "../../lib/query-keys";
import { renderWithQuery } from "../../lib/render-with-query";
import AddOverlay from "./AddOverlay.svelte";

const { loadMonthView, sendMutation, fetchSummary } = vi.hoisted(() => ({
  loadMonthView: vi.fn(),
  sendMutation: vi.fn(),
  fetchSummary: vi.fn(),
}));
vi.mock("../../lib/api", () => ({
  loadMonthView,
  sendMutation,
  fetchSummary,
  fetchExpenseCategories: vi.fn(),
  fetchInvestmentCategories: vi.fn(),
  fetchExpenses: vi.fn(),
  fetchInvestments: vi.fn(),
  fetchIncomes: vi.fn(),
  fetchFeatures: vi.fn(),
  fetchRecurrentIncome: vi.fn(),
}));

const user: User = { id: "u1", email: "ada@example.com", timezone: "UTC" };

const allFeatures: Feature[] = [
  { id: "limits", name: "Limits", enabled: true },
  { id: "income", name: "Income", enabled: true },
  { id: "investments", name: "Investments", enabled: true },
  { id: "cash", name: "Cash", enabled: true },
  { id: "recurrentIncome", name: "Recurrent Income", enabled: true },
];

function makeSnapshot(overrides: Partial<MonthView> = {}): MonthView {
  return {
    month: { year: 2026, month: 9 },
    categories: [
      { id: "c1", name: "Groceries", defaultLimit: 400, archived: false },
    ],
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
    canSetOpening: true,
    openingSet: false,
    limits: [],
    targets: [],
    features: allFeatures,
    ...overrides,
  };
}

beforeEach(() => {
  loadMonthView.mockReset();
  sendMutation.mockReset();
  fetchSummary.mockReset();
  fetchSummary.mockResolvedValue({
    month: { year: 2026, month: 9 },
    opening: 0,
    remainder: 0,
    closing: 0,
    canSetOpening: true,
    openingSet: false,
    limits: [],
    targets: [],
  });
});

describe("AddOverlay", () => {
  it("records one Expense when Add is tapped again before the first save finishes", async () => {
    const expenses: Expense[] = [];
    let releaseSave: () => void = () => {};
    const saveHeld = new Promise<void>((resolve) => {
      releaseSave = resolve;
    });
    sendMutation.mockImplementation(
      async (
        _url: string,
        request: { body: { amount: number; date: string; description: string } },
      ) => {
        const expense = {
          id: String(expenses.length + 1),
          categoryId: "c1",
          amount: request.body.amount,
          date: request.body.date,
          description: request.body.description,
        };
        expenses.push(expense);
        await saveHeld;
        return { ok: true, body: { expense } };
      },
    );

    const { store, client } = renderWithQuery(AddOverlay, user, makeSnapshot(), {}, (ticket) => {
      ticket.pick = { kind: "expense", id: "c1" };
    });
    (screen.getByLabelText("Amount") as HTMLInputElement).value = "12.5";
    (screen.getByLabelText("Date") as HTMLInputElement).value = "2026-09-04";
    (screen.getByLabelText("Description") as HTMLInputElement).value = "market";

    screen.getByRole("button", { name: "Add Expense" }).click();
    screen.getByRole("button", { name: "Add Expense" }).click();
    releaseSave();

    await vi.waitFor(() => {
      expect(client.getQueryData<Expense[]>(queryKeys.expenses(store.month))).toEqual([
        {
          id: "1",
          categoryId: "c1",
          amount: 12.5,
          date: "2026-09-04",
          description: "market",
        },
      ]);
    });
  });
});
