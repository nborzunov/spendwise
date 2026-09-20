// @vitest-environment jsdom
import { render, screen } from "@testing-library/svelte";
import { describe, expect, it } from "vitest";
import type { Feature, LedgerSnapshot, User } from "@finance-tracker/domain";
import { createTicketStore } from "../lib/store.svelte";
import MonthPage from "./MonthPage.svelte";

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
    categories: [{ id: "c1", name: "food", defaultLimit: 300 }],
    investmentCategories: [{ id: "i1", name: "Crypto", defaultTarget: 100 }],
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

function renderMonth(snapshot: LedgerSnapshot) {
  return render(MonthPage, { props: { store: createTicketStore(user, snapshot) } });
}

describe("MonthPage feature gating", () => {
  it("shows the Investment section when the investments feature is on", () => {
    renderMonth(makeSnapshot());
    expect(screen.getByRole("button", { name: "Add Investment Category" })).toBeInTheDocument();
    expect(screen.getByText("Crypto")).toBeInTheDocument();
  });

  it("hides the Investment section when the investments feature is off", () => {
    renderMonth(
      makeSnapshot({
        features: allFeatures.map((feature) =>
          feature.id === "investments" ? { ...feature, enabled: false } : feature,
        ),
      }),
    );
    expect(screen.queryByRole("button", { name: "Add Investment Category" })).toBeNull();
    expect(screen.queryByText("Crypto")).toBeNull();
  });

  it("shows spent over Limit when the Limits feature is on", () => {
    renderMonth(
      makeSnapshot({
        expenses: [{ id: "e1", categoryId: "c1", amount: 80, date: "2026-09-04", description: "lidl" }],
        limits: [{ categoryId: "c1", limit: 300, spent: 80, overspend: false }],
      }),
    );
    expect(screen.getByText("80 / 300")).toBeInTheDocument();
  });

  it("shows only the spent amount when the Limits feature is off", () => {
    renderMonth(
      makeSnapshot({
        features: allFeatures.map((feature) =>
          feature.id === "limits" ? { ...feature, enabled: false } : feature,
        ),
        expenses: [{ id: "e1", categoryId: "c1", amount: 80, date: "2026-09-04", description: "lidl" }],
        limits: [{ categoryId: "c1", limit: 300, spent: 80, overspend: false }],
      }),
    );
    expect(screen.getByText("food")).toBeInTheDocument();
    expect(screen.queryByText("80 / 300")).toBeNull();
  });
});
