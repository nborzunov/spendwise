// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { User } from "@finance-tracker/domain";
import type { MonthView } from "./month-view";

import { QueryClient } from "@tanstack/svelte-query";

const loadMonthView = vi.fn();
const sendMutation = vi.fn();
const fetchSummary = vi.fn();
vi.mock("./api", () => ({
  loadMonthView: (...args: unknown[]) => loadMonthView(...args),
  sendMutation: (...args: unknown[]) => sendMutation(...args),
  fetchSummary: (...args: unknown[]) => fetchSummary(...args),
  fetchExpenseCategories: vi.fn(),
  fetchInvestmentCategories: vi.fn(),
  fetchExpenses: vi.fn(),
  fetchInvestments: vi.fn(),
  fetchIncomes: vi.fn(),
  fetchFeatures: vi.fn(),
  fetchRecurrentIncome: vi.fn(),
}));

const { createTicketStore } = await import("./store.svelte");

const user: User = { id: "u1", email: "ada@example.com", timezone: "UTC" };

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
    features: [
      { id: "limits", name: "Limits", enabled: true },
      { id: "income", name: "Income", enabled: true },
      { id: "investments", name: "Investments", enabled: true },
      { id: "cash", name: "Cash", enabled: true },
      { id: "recurrentIncome", name: "Recurrent Income", enabled: true },
    ],
    ...overrides,
  };
}

beforeEach(() => {
  loadMonthView.mockReset();
  sendMutation.mockReset();
  fetchSummary.mockReset();
  loadMonthView.mockResolvedValue(makeSnapshot());
  sendMutation.mockResolvedValue({ ok: true });
  fetchSummary.mockResolvedValue({
    month: { year: 2026, month: 9 },
    opening: 0,
    remainder: -80,
    closing: -80,
    canSetOpening: true,
    openingSet: false,
    limits: [{ categoryId: "c1", limit: 300, spent: 80, overspend: false }],
    targets: [],
  });
});

describe("a mutation", () => {
  it("patches the query cache from the response and skips loadMonthView when a client is present", async () => {
    const client = new QueryClient();
    const store = createTicketStore(user, makeSnapshot(), client);
    store.pick = { kind: "expense", id: "c1" };
    sendMutation.mockResolvedValue({
      ok: true,
      body: {
        expense: {
          id: "e9",
          categoryId: "c1",
          amount: 80,
          date: "2026-09-05",
          description: "lidl",
        },
      },
    });
    await store.addTransaction({
      amount: 80,
      date: "2026-09-05",
      description: "lidl",
      categoryId: "c1",
    });
    expect(loadMonthView).not.toHaveBeenCalled();
    expect(fetchSummary).toHaveBeenCalled();
    expect(store.snapshot.expenses.some((row) => row.id === "e9")).toBe(true);
    expect(store.snapshot.remainder).toBe(-80);
  });

  it("closes the overlay and reloads the Month when the change lands", async () => {
    const store = createTicketStore(user, makeSnapshot());
    store.openOverlay("recurrent");
    const ok = await store.mutate("/recurrent-income", { method: "DELETE" });
    expect(ok).toBe(true);
    expect(store.overlay).toBeNull();
    expect(loadMonthView).toHaveBeenCalledTimes(1);
    expect(store.status).toBe("");
  });

  it("says why a change failed and leaves the overlay open", async () => {
    sendMutation.mockResolvedValue({ ok: false, error: "Nope." });
    const store = createTicketStore(user, makeSnapshot());
    store.openOverlay("recurrent");
    const ok = await store.mutate("/recurrent-income", { method: "DELETE" });
    expect(ok).toBe(false);
    expect(store.status).toBe("Nope.");
    expect(store.overlay).toBe("recurrent");
    expect(loadMonthView).not.toHaveBeenCalled();
  });
});

describe("saving a Category", () => {
  it("records an Expense Category's name and this Month's Limit, then reloads once", async () => {
    const store = createTicketStore(user, makeSnapshot());
    store.openCategory("c1", "expense");
    await store.saveCategory({ name: "groceries", cap: 250, defaultCap: 400 });

    expect(sendMutation).toHaveBeenNthCalledWith(
      1,
      "/expense-categories/c1",
      { method: "PATCH", body: { name: "groceries", defaultLimit: 400 } },
    );
    expect(sendMutation).toHaveBeenNthCalledWith(
      2,
      "/month-limits/c1",
      { method: "PATCH", body: { limit: 250, year: 2026, month: 9 } },
    );
    expect(sendMutation).toHaveBeenCalledTimes(2);
    expect(loadMonthView).toHaveBeenCalledTimes(1);
  });

  it("records only an Expense Category's name when Limits are off", async () => {
    const snapshot = makeSnapshot({
      features: [{ id: "limits", name: "Limits", enabled: false }],
    });
    loadMonthView.mockResolvedValue(snapshot);
    const store = createTicketStore(user, snapshot);
    store.openCategory("c1", "expense");
    await store.saveCategory({ name: "groceries", cap: 250, defaultCap: 400 });

    expect(sendMutation).toHaveBeenCalledTimes(1);
    expect(sendMutation).toHaveBeenCalledWith("/expense-categories/c1", {
      method: "PATCH",
      body: { name: "groceries" },
    });
    expect(loadMonthView).toHaveBeenCalledTimes(1);
  });

  it("records an Investment Category's name and this Month's Target", async () => {
    const store = createTicketStore(user, makeSnapshot());
    store.openCategory("i1", "investment");
    await store.saveCategory({ name: "coins", cap: 150, defaultCap: 200 });

    expect(sendMutation).toHaveBeenNthCalledWith(
      1,
      "/investment-categories/i1",
      { method: "PATCH", body: { name: "coins", defaultTarget: 200 } },
    );
    expect(sendMutation).toHaveBeenNthCalledWith(
      2,
      "/month-targets/i1",
      { method: "PATCH", body: { target: 150, year: 2026, month: 9 } },
    );
    expect(loadMonthView).toHaveBeenCalledTimes(1);
  });

  it("records a kind change before saving the Category on its new side", async () => {
    const store = createTicketStore(user, makeSnapshot());
    store.openCategory("c1", "expense");
    await store.saveCategory({ name: "food", cap: 150, defaultCap: 200, kind: "investment" });

    expect(sendMutation).toHaveBeenNthCalledWith(1, "/categories/c1/kind", {
      method: "PATCH",
      body: { kind: "investment" },
    });
    expect(sendMutation).toHaveBeenNthCalledWith(2, "/investment-categories/c1", {
      method: "PATCH",
      body: { name: "food", defaultTarget: 200 },
    });
    expect(sendMutation).toHaveBeenNthCalledWith(3, "/month-targets/c1", {
      method: "PATCH",
      body: { target: 150, year: 2026, month: 9 },
    });
  });

  it("leaves the Category page on the new side after a kind change", async () => {
    loadMonthView.mockResolvedValue(
      makeSnapshot({
        categories: [],
        investmentCategories: [{ id: "c1", name: "food", defaultTarget: 200, archived: false }],
      }),
    );
    const store = createTicketStore(user, makeSnapshot());
    store.openCategory("c1", "expense");
    await store.saveCategory({ name: "food", cap: 150, defaultCap: 200, kind: "investment" });

    expect(store.categoryKind).toBe("investment");
    expect(loadMonthView).toHaveBeenCalledTimes(1);
  });

  it("leaves the Category on its current side when the kind change fails", async () => {
    sendMutation.mockResolvedValueOnce({ ok: false, error: "an investment category with that name already exists" });
    const store = createTicketStore(user, makeSnapshot());
    store.openCategory("c1", "expense");
    await store.saveCategory({ name: "food", cap: 150, defaultCap: 200, kind: "investment" });

    expect(sendMutation).toHaveBeenCalledTimes(1);
    expect(store.categoryKind).toBe("expense");
    expect(loadMonthView).not.toHaveBeenCalled();
  });

  it("does not record a kind change when the kind stays the same", async () => {
    const store = createTicketStore(user, makeSnapshot());
    store.openCategory("c1", "expense");
    await store.saveCategory({ name: "food", cap: 150, defaultCap: 200, kind: "expense" });

    expect(sendMutation).toHaveBeenCalledTimes(2);
    expect(sendMutation).toHaveBeenNthCalledWith(1, "/expense-categories/c1", {
      method: "PATCH",
      body: { name: "food", defaultLimit: 200 },
    });
  });

  it("closes the overlay once the Category save lands", async () => {
    const store = createTicketStore(user, makeSnapshot());
    store.openCategory("c1", "expense");
    store.openOverlay("edit-category");
    await store.saveCategory({ name: "groceries", cap: 250, defaultCap: 400 });

    expect(store.overlay).toBeNull();
  });

  it("reloads the Month and keeps the reason on the open overlay when a later step fails", async () => {
    sendMutation.mockResolvedValueOnce({ ok: true });
    sendMutation.mockResolvedValueOnce({ ok: false, error: "an investment category with that name already exists" });
    loadMonthView.mockResolvedValue(
      makeSnapshot({
        categories: [],
        investmentCategories: [{ id: "c1", name: "food", defaultTarget: 300, archived: false }],
      }),
    );
    const store = createTicketStore(user, makeSnapshot());
    store.openCategory("c1", "expense");
    store.openOverlay("edit-category");
    await store.saveCategory({ name: "coins", cap: 150, defaultCap: 200, kind: "investment" });

    expect(loadMonthView).toHaveBeenCalledTimes(1);
    expect(store.categoryKind).toBe("investment");
    expect(store.overlay).toBe("edit-category");
    expect(store.status).toBe("an investment category with that name already exists");
  });

  it("keeps the overlay open and says why a Category save failed", async () => {
    sendMutation.mockResolvedValue({ ok: false, error: "an expense category with that name already exists" });
    const store = createTicketStore(user, makeSnapshot());
    store.openCategory("c1", "expense");
    store.openOverlay("edit-category");
    await store.saveCategory({ name: "groceries", cap: 250, defaultCap: 400 });

    expect(store.overlay).toBe("edit-category");
    expect(store.status).toBe("an expense category with that name already exists");
  });
});

describe("a loaded Month", () => {
  it("stays on a Category that changed kind", async () => {
    loadMonthView.mockResolvedValue(
      makeSnapshot({
        categories: [],
        investmentCategories: [{ id: "c1", name: "food", defaultTarget: 200, archived: false }],
      }),
    );
    const store = createTicketStore(user, makeSnapshot());
    store.openCategory("c1", "expense");
    await store.refresh({ year: 2026, month: 9 });

    expect(store.page).toBe("category");
    expect(store.categoryKind).toBe("investment");
  });

  it("returns to the Month when the Category is gone", async () => {
    loadMonthView.mockResolvedValue(makeSnapshot({ categories: [], investmentCategories: [] }));
    const store = createTicketStore(user, makeSnapshot());
    store.openCategory("c1", "expense");
    await store.refresh({ year: 2026, month: 9 });

    expect(store.page).toBe("month");
  });

  it("stays on an archived Category", async () => {
    loadMonthView.mockResolvedValue(
      makeSnapshot({
        categories: [],
        archivedCategories: [{ id: "c1", name: "food", defaultLimit: 300, archived: true }],
      }),
    );
    const store = createTicketStore(user, makeSnapshot());
    store.openCategory("c1", "expense");
    await store.refresh({ year: 2026, month: 9 });

    expect(store.page).toBe("category");
    expect(store.categoryKind).toBe("expense");
  });
});

describe("opening Add", () => {
  it("does not remember an archived Category", () => {
    const store = createTicketStore(
      user,
      makeSnapshot({
        categories: [{ id: "c2", name: "groceries", defaultLimit: 400, archived: false }],
        archivedCategories: [{ id: "c1", name: "food", defaultLimit: 300, archived: true }],
      }),
    );
    store.openCategory("c1", "expense");
    store.openAdd({ kind: "expense", id: "c1" });

    expect(store.pick).not.toEqual({ kind: "expense", id: "c1" });
  });
});

describe("archiving a Category", () => {
  it("records that the open Category is archived", async () => {
    const store = createTicketStore(user, makeSnapshot());
    store.openCategory("c1", "expense");
    await store.setCategoryArchived(true);

    expect(sendMutation).toHaveBeenCalledWith("/categories/c1/archived", {
      method: "PATCH",
      body: { archived: true },
    });
  });
});

describe("reordering Categories", () => {
  it("records the full order and reloads the Month", async () => {
    const store = createTicketStore(user, makeSnapshot());
    await store.reorderCategories("expense", ["c2", "c1"]);

    expect(sendMutation).toHaveBeenCalledWith("/category-order", {
      method: "PUT",
      body: { kind: "expense", ids: ["c2", "c1"] },
    });
    expect(loadMonthView).toHaveBeenCalledTimes(1);
  });
});

describe("a failed Category name", () => {
  it("does not record this Month's Limit or reload the Month", async () => {
    sendMutation.mockResolvedValueOnce({ ok: false, error: "Duplicate name." });
    const store = createTicketStore(user, makeSnapshot());
    store.openCategory("c1", "expense");
    await store.saveCategory({ name: "groceries", cap: 250, defaultCap: 400 });

    expect(sendMutation).toHaveBeenCalledTimes(1);
    expect(loadMonthView).not.toHaveBeenCalled();
    expect(store.status).toBe("Duplicate name.");
  });
});
