// @vitest-environment jsdom
import { render, screen } from "@testing-library/svelte";
import { describe, expect, it } from "vitest";
import type { Feature, LedgerSnapshot, User } from "@finance-tracker/domain";
import { createTicketStore } from "../lib/store.svelte";
import CategoryPage from "./CategoryPage.svelte";

const user: User = { id: "u1", email: "ada@example.com", timezone: "UTC" };

const allFeatures: Feature[] = [
  { id: "limits", name: "Limits", enabled: true },
  { id: "income", name: "Income", enabled: true },
  { id: "investments", name: "Investments", enabled: true },
  { id: "cash", name: "Cash", enabled: true },
  { id: "recurrentIncome", name: "Recurrent Income", enabled: true },
];

function makeSnapshot(overrides: Partial<LedgerSnapshot> = {}): LedgerSnapshot {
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

function renderCategory(snapshot: LedgerSnapshot) {
  const store = createTicketStore(user, snapshot);
  store.openCategory("c1", "expense");
  return { store, ...render(CategoryPage, { props: { store } }) };
}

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
});
