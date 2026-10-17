// @vitest-environment jsdom
import { screen } from "@testing-library/svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Feature, User } from "@finance-tracker/domain";
import type { MonthView } from "../lib/month-view";
import { renderWithQuery } from "../lib/render-with-query";
import MonthPage from "./MonthPage.svelte";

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
    archivedCategories: [],
    archivedInvestmentCategories: [],
    features: allFeatures,
    ...overrides,
  };
}

function renderMonth(snapshot: MonthView) {
  return renderWithQuery(MonthPage, user, snapshot);
}

beforeEach(() => {
  loadMonthView.mockReset();
  sendMutation.mockReset();
  loadMonthView.mockResolvedValue(makeSnapshot());
  sendMutation.mockResolvedValue({ ok: true });
});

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

function categoryRow(name: string): HTMLElement {
  const row = screen.getByText(name).closest("button");
  if (!row) {
    throw new Error(`no Category row for ${name}`);
  }
  return row;
}

describe("MonthPage Category emphasis", () => {
  it("marks a Category over its Limit as overspent", () => {
    renderMonth(
      makeSnapshot({
        expenses: [{ id: "e1", categoryId: "c1", amount: 450, date: "2026-09-04", description: "market" }],
        limits: [{ categoryId: "c1", limit: 300, spent: 450, overspend: true }],
      }),
    );
    expect(categoryRow("food")).toHaveClass("over");
  });

  it("leaves a Category within its Limit unmarked", () => {
    renderMonth(
      makeSnapshot({
        expenses: [{ id: "e1", categoryId: "c1", amount: 80, date: "2026-09-04", description: "lidl" }],
        limits: [{ categoryId: "c1", limit: 300, spent: 80, overspend: false }],
      }),
    );
    expect(categoryRow("food")).not.toHaveClass("over");
    expect(categoryRow("food")).not.toHaveClass("idle");
  });

  it("marks a Category with no spending as idle", () => {
    renderMonth(makeSnapshot({ limits: [{ categoryId: "c1", limit: 300, spent: 0, overspend: false }] }));
    expect(categoryRow("food")).toHaveClass("idle");
  });

  it("marks an Investment Category with nothing invested as idle", () => {
    renderMonth(makeSnapshot({ targets: [{ categoryId: "i1", target: 100, invested: 0, success: false }] }));
    expect(categoryRow("Crypto")).toHaveClass("idle");
  });

  it("does not mark an Investment Category that has money in it", () => {
    renderMonth(
      makeSnapshot({
        investments: [
          { id: "v1", categoryId: "i1", amount: 120, date: "2026-09-04", description: "btc" },
        ],
        targets: [{ categoryId: "i1", target: 100, invested: 120, success: true }],
      }),
    );
    expect(categoryRow("Crypto")).not.toHaveClass("idle");
  });
});

const threeCategories = [
  { id: "c1", name: "food", defaultLimit: 300, archived: false },
  { id: "c2", name: "rent", defaultLimit: 900, archived: false },
  { id: "c3", name: "travel", defaultLimit: 100, archived: false },
];

describe("MonthPage Category reordering", () => {
  it("offers Reorder once there is more than one Expense Category", () => {
    renderMonth(makeSnapshot({ categories: threeCategories }));
    expect(screen.getByRole("button", { name: "Reorder Expense Categories" })).toBeInTheDocument();
  });

  it("does not offer Reorder for a lone Category", () => {
    renderMonth(makeSnapshot({ investmentCategories: [] }));
    expect(screen.queryByRole("button", { name: "Reorder Expense Categories" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Reorder Investment Categories" })).toBeNull();
  });

  it("swaps a Category with the one below it and saves the new order", async () => {
    renderMonth(makeSnapshot({ categories: threeCategories }));
    screen.getByRole("button", { name: "Reorder Expense Categories" }).click();

    const down = await screen.findByRole("button", { name: "Move food down" });
    down.click();

    expect(sendMutation).toHaveBeenCalledWith("/category-order", {
      method: "PUT",
      body: { kind: "expense", ids: ["c2", "c1", "c3"] },
    });
  });

  it("ignores a second move while the first is still in flight", async () => {
    let settle = () => {};
    sendMutation.mockReturnValue(
      new Promise((resolve) => {
        settle = () => resolve({ ok: true });
      }),
    );
    renderMonth(makeSnapshot({ categories: threeCategories }));
    screen.getByRole("button", { name: "Reorder Expense Categories" }).click();

    const down = await screen.findByRole("button", { name: "Move food down" });
    down.click();
    down.click();

    expect(sendMutation).toHaveBeenCalledTimes(1);
    settle();
  });

  it("leaves the ends of the list without a way to fall off them", async () => {
    renderMonth(makeSnapshot({ categories: threeCategories }));
    screen.getByRole("button", { name: "Reorder Expense Categories" }).click();

    expect(await screen.findByRole("button", { name: "Move food down" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Move food up" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Move travel down" })).toBeNull();
    expect(screen.getByRole("button", { name: "Move travel up" })).toBeInTheDocument();
  });

  it("stops reordering on Done and goes back to openable Categories", async () => {
    renderMonth(makeSnapshot({ categories: threeCategories }));
    screen.getByRole("button", { name: "Reorder Expense Categories" }).click();

    const done = await screen.findByRole("button", { name: "Done", exact: true });
    done.click();

    expect(await screen.findByRole("button", { name: "Reorder Expense Categories" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Move food down" })).toBeNull();
  });
});

describe("MonthPage archived Categories", () => {
  it("does not list an archived Category that has no spending this Month", () => {
    renderMonth(
      makeSnapshot({
        categories: [threeCategories[0]],
        archivedCategories: [{ id: "c2", name: "rent", defaultLimit: 900, archived: true }],
      }),
    );
    expect(screen.queryByText("Archived")).toBeNull();
    expect(screen.queryByText("rent")).toBeNull();
  });

  it("keeps an archived Category with spending on the Month list, with its name struck", () => {
    renderMonth(
      makeSnapshot({
        categories: [{ id: "c2", name: "rent", defaultLimit: 900, archived: true }],
        archivedCategories: [{ id: "c2", name: "rent", defaultLimit: 900, archived: true }],
        expenses: [{ id: "e1", categoryId: "c2", amount: 80, date: "2026-09-04", description: "flat" }],
        limits: [{ categoryId: "c2", limit: 900, spent: 80, overspend: false }],
      }),
    );
    expect(screen.queryByText("Archived")).toBeNull();
    expect(categoryRow("rent")).toBeInTheDocument();
    expect(screen.getByText("rent")).toHaveClass("struck");
  });
});
