// @vitest-environment jsdom

import type { Feature, User } from "@finance-tracker/domain";
import type { MonthView } from "../../lib/month-view";
import { render, screen } from "@testing-library/svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTicketStore } from "../../lib/store.svelte";
import AddOverlay from "./AddOverlay.svelte";

const { loadMonthView, sendMutation } = vi.hoisted(() => ({
  loadMonthView: vi.fn(),
  sendMutation: vi.fn(),
}));
vi.mock("../../lib/api", () => ({ loadMonthView, sendMutation }));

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
});

describe("AddOverlay", () => {
  it("records one Expense when Add is tapped again before the first save finishes", async () => {
    const expenses: MonthView["expenses"] = [];
    let releaseSave: () => void = () => {};
    const saveHeld = new Promise<void>((resolve) => {
      releaseSave = resolve;
    });
    sendMutation.mockImplementation(
      async (
        _url: string,
        request: { body: MonthView["expenses"][number] },
      ) => {
        expenses.push({
          id: String(expenses.length + 1),
          categoryId: "c1",
          amount: request.body.amount,
          date: request.body.date,
          description: request.body.description,
        });
        await saveHeld;
        return { ok: true };
      },
    );
    loadMonthView.mockImplementation(async () =>
      makeSnapshot({ expenses: expenses.map((expense) => ({ ...expense })) }),
    );

    const store = createTicketStore(user, makeSnapshot());
    render(AddOverlay, { props: { store } });
    (screen.getByLabelText("Amount") as HTMLInputElement).value = "12.5";
    (screen.getByLabelText("Date") as HTMLInputElement).value = "2026-09-04";
    (screen.getByLabelText("Description") as HTMLInputElement).value = "market";

    screen.getByRole("button", { name: "Add Expense" }).click();
    screen.getByRole("button", { name: "Add Expense" }).click();
    releaseSave();

    await vi.waitFor(() => {
      expect(store.snapshot.expenses).toEqual([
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
