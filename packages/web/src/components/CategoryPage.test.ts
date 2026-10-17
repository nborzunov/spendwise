// @vitest-environment jsdom
import { screen } from "@testing-library/svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Feature, User } from "@finance-tracker/domain";
import type { MonthView } from "../lib/month-view";
import { renderWithQuery } from "../lib/render-with-query";
import CategoryPage from "./CategoryPage.svelte";

const { loadMonthView, sendMutation } = vi.hoisted(() => ({
  loadMonthView: vi.fn(),
  sendMutation: vi.fn(),
}));
vi.mock("../lib/api", () => ({
  loadMonthView,
  sendMutation,
  fetchSummary: vi.fn(),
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
    categories: [{ id: "c1", name: "food", defaultLimit: 300, archived: false }],
    investmentCategories: [{ id: "i1", name: "Crypto", defaultTarget: 100, archived: false }],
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

function renderCategory(snapshot: MonthView) {
  return renderWithQuery(CategoryPage, user, snapshot, {}, (store) => {
    store.openCategory("c1", "expense");
  });
}

beforeEach(() => {
  loadMonthView.mockReset();
  sendMutation.mockReset();
  loadMonthView.mockResolvedValue(makeSnapshot());
  sendMutation.mockResolvedValue({ ok: true });
});

describe("CategoryPage", () => {
  it("lists this Month's Transactions for the Category", () => {
    renderCategory(
      makeSnapshot({
        expenses: [
          { id: "e1", categoryId: "c1", amount: 80, date: "2026-09-04", description: "lidl" },
          { id: "e2", categoryId: "other", amount: 20, date: "2026-09-05", description: "kiosk" },
        ],
      }),
    );
    expect(screen.getByText("lidl")).toBeInTheDocument();
    expect(screen.queryByText("kiosk")).toBeNull();
  });

  it("offers Edit instead of an inline Category form", () => {
    renderCategory(makeSnapshot());
    expect(screen.getByRole("button", { name: "Edit Category" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Name")).toBeNull();
  });

  it("opens the edit-category overlay from Edit", async () => {
    const { store } = renderCategory(makeSnapshot());
    screen.getByRole("button", { name: "Edit Category" }).click();
    expect(store.overlay).toBe("edit-category");
  });

  it("does not offer Add on an archived Category", () => {
    renderCategory(
      makeSnapshot({
        categories: [],
        archivedCategories: [{ id: "c1", name: "food", defaultLimit: 300, archived: true }],
      }),
    );
    expect(screen.getAllByRole("button", { name: "Add" })).toHaveLength(1);
  });

  it("offers Archive on a live Category", () => {
    renderCategory(makeSnapshot());
    expect(screen.getByRole("button", { name: "Archive" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Restore" })).toBeNull();
  });

  it("offers Restore on an archived Category", () => {
    renderCategory(
      makeSnapshot({
        categories: [],
        archivedCategories: [{ id: "c1", name: "food", defaultLimit: 300, archived: true }],
      }),
    );
    expect(screen.getByRole("button", { name: "Restore" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Archive" })).toBeNull();
  });

  it("archives from the page", async () => {
    renderCategory(makeSnapshot());
    screen.getByRole("button", { name: "Archive" }).click();
    await vi.waitFor(() => expect(sendMutation).toHaveBeenCalled());
    expect(sendMutation).toHaveBeenCalledWith("/categories/c1/archived", {
      method: "PATCH",
      body: { archived: true },
    });
  });
});
