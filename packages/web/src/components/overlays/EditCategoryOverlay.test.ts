// @vitest-environment jsdom
import { screen } from "@testing-library/svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Feature, User } from "@finance-tracker/domain";
import type { MonthView } from "../../lib/month-view";
import { renderWithQuery } from "../../lib/render-with-query";
import EditCategoryOverlay from "./EditCategoryOverlay.svelte";

const { loadMonthView, sendMutation } = vi.hoisted(() => ({
  loadMonthView: vi.fn(),
  sendMutation: vi.fn(),
}));
vi.mock("../../lib/api", () => ({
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
    limits: [{ categoryId: "c1", limit: 300, spent: 0, overspend: false }],
    targets: [{ categoryId: "i1", target: 100, invested: 0, success: false }],
    features: allFeatures,
    ...overrides,
  };
}

function renderOverlay(snapshot: MonthView) {
  return renderWithQuery(EditCategoryOverlay, user, snapshot, {}, (store) => {
    store.openCategory("c1", "expense");
    store.openOverlay("edit-category");
  });
}

beforeEach(() => {
  loadMonthView.mockReset();
  sendMutation.mockReset();
  loadMonthView.mockResolvedValue(makeSnapshot());
  sendMutation.mockResolvedValue({ ok: true });
});

describe("EditCategoryOverlay", () => {
  it("edits the Category's name and caps", () => {
    renderOverlay(makeSnapshot());
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("food");
    expect((screen.getByLabelText("This Month's Limit") as HTMLInputElement).value).toBe("300");
    expect((screen.getByLabelText("Default Limit") as HTMLInputElement).value).toBe("300");
  });

  it("marks the kind the Category has today", () => {
    renderOverlay(makeSnapshot());
    expect(screen.getByRole("button", { name: "Expense" })).toHaveAttribute("aria-current", "true");
    expect(screen.getByRole("button", { name: "Investment" })).not.toHaveAttribute("aria-current");
  });

  it("relabels the caps as Targets once Investment is chosen", async () => {
    renderOverlay(makeSnapshot());
    screen.getByRole("button", { name: "Investment" }).click();

    expect(await screen.findByLabelText("This Month's Target")).toBeInTheDocument();
    expect(screen.getByLabelText("Default Target")).toBeInTheDocument();
    expect(screen.queryByLabelText("This Month's Limit")).toBeNull();
  });

  it("sends the chosen kind along on Save", async () => {
    renderOverlay(makeSnapshot());
    screen.getByRole("button", { name: "Investment" }).click();
    (await screen.findByRole("button", { name: "Save" })).click();
    await vi.waitFor(() => expect(sendMutation).toHaveBeenCalled());

    expect(sendMutation).toHaveBeenNthCalledWith(1, "/categories/c1/kind", {
      method: "PATCH",
      body: { kind: "investment" },
    });
  });

  it("offers no kind choice when the Investments feature is off", () => {
    renderOverlay(
      makeSnapshot({
        features: allFeatures.map((feature) =>
          feature.id === "investments" ? { ...feature, enabled: false } : feature,
        ),
      }),
    );
    expect(screen.queryByRole("button", { name: "Investment" })).toBeNull();
  });

  it("does not offer Archive or Restore", () => {
    renderOverlay(makeSnapshot());
    expect(screen.queryByRole("button", { name: "Archive" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Restore" })).toBeNull();
  });
});
