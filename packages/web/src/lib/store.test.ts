// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Expense, ExpenseCategory, Feature, User } from "@finance-tracker/domain";
import { QueryClient } from "@tanstack/svelte-query";
import type { MonthView } from "./month-view";
import { queryKeys } from "./query-keys";

const loadMonthView = vi.fn();
const sendMutation = vi.fn();
const fetchSummary = vi.fn();
const fetchExpenseCategories = vi.fn();
const fetchInvestmentCategories = vi.fn();
const fetchExpenses = vi.fn();
const fetchInvestments = vi.fn();
const fetchIncomes = vi.fn();
const fetchFeatures = vi.fn();
const fetchRecurrentIncome = vi.fn();
vi.mock("./api", () => ({
  loadMonthView: (...args: unknown[]) => loadMonthView(...args),
  sendMutation: (...args: unknown[]) => sendMutation(...args),
  fetchSummary: (...args: unknown[]) => fetchSummary(...args),
  fetchExpenseCategories: (...args: unknown[]) => fetchExpenseCategories(...args),
  fetchInvestmentCategories: (...args: unknown[]) => fetchInvestmentCategories(...args),
  fetchExpenses: (...args: unknown[]) => fetchExpenses(...args),
  fetchInvestments: (...args: unknown[]) => fetchInvestments(...args),
  fetchIncomes: (...args: unknown[]) => fetchIncomes(...args),
  fetchFeatures: (...args: unknown[]) => fetchFeatures(...args),
  fetchRecurrentIncome: (...args: unknown[]) => fetchRecurrentIncome(...args),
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

function clientFor(view: MonthView = makeSnapshot()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const store = createTicketStore(user, view, client);
  return { client, store };
}

function mirrorFetchers(view: MonthView): void {
  fetchSummary.mockResolvedValue({
    month: view.month,
    opening: view.opening,
    remainder: view.remainder,
    closing: view.closing,
    canSetOpening: view.canSetOpening,
    openingSet: view.openingSet,
    limits: view.limits,
    targets: view.targets,
  });
  fetchExpenseCategories.mockResolvedValue([...view.categories, ...view.archivedCategories]);
  fetchInvestmentCategories.mockResolvedValue([
    ...view.investmentCategories,
    ...view.archivedInvestmentCategories,
  ]);
  fetchExpenses.mockResolvedValue(view.expenses);
  fetchInvestments.mockResolvedValue(view.investments);
  fetchIncomes.mockResolvedValue(view.incomes);
  fetchFeatures.mockResolvedValue(view.features);
  fetchRecurrentIncome.mockResolvedValue(view.recurrentIncome);
}

beforeEach(() => {
  loadMonthView.mockReset();
  sendMutation.mockReset();
  fetchSummary.mockReset();
  fetchExpenseCategories.mockReset();
  fetchInvestmentCategories.mockReset();
  fetchExpenses.mockReset();
  fetchInvestments.mockReset();
  fetchIncomes.mockReset();
  fetchFeatures.mockReset();
  fetchRecurrentIncome.mockReset();
  loadMonthView.mockResolvedValue(makeSnapshot());
  sendMutation.mockResolvedValue({ ok: true });
  mirrorFetchers(makeSnapshot());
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
    const { client, store } = clientFor();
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
    const expenses = client.getQueryData<Expense[]>(queryKeys.expenses(store.month));
    expect(expenses?.some((row) => row.id === "e9")).toBe(true);
    expect(client.getQueryData(queryKeys.summary(store.month))).toMatchObject({ remainder: -80 });
  });

  it("closes the overlay after a successful change", async () => {
    const { store } = clientFor();
    store.openOverlay("recurrent");
    const ok = await store.mutate("/recurrent-income", { method: "DELETE" });
    expect(ok).toBe(true);
    expect(store.overlay).toBeNull();
    expect(loadMonthView).not.toHaveBeenCalled();
    expect(store.status).toBe("");
  });

  it("says why a change failed and leaves the overlay open", async () => {
    sendMutation.mockResolvedValue({ ok: false, error: "Nope." });
    const { store } = clientFor();
    store.openOverlay("recurrent");
    const ok = await store.mutate("/recurrent-income", { method: "DELETE" });
    expect(ok).toBe(false);
    expect(store.status).toBe("Nope.");
    expect(store.overlay).toBe("recurrent");
    expect(loadMonthView).not.toHaveBeenCalled();
  });
});

describe("saving a Category", () => {
  it("records an Expense Category's name and this Month's Limit, then refetches categories", async () => {
    const { store } = clientFor();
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
    expect(fetchExpenseCategories).toHaveBeenCalled();
    expect(loadMonthView).not.toHaveBeenCalled();
  });

  it("records only an Expense Category's name when Limits are off", async () => {
    const snapshot = makeSnapshot({
      features: [{ id: "limits", name: "Limits", enabled: false }],
    });
    mirrorFetchers(snapshot);
    const { store } = clientFor(snapshot);
    store.openCategory("c1", "expense");
    await store.saveCategory({ name: "groceries", cap: 250, defaultCap: 400 });

    expect(sendMutation).toHaveBeenCalledTimes(1);
    expect(sendMutation).toHaveBeenCalledWith("/expense-categories/c1", {
      method: "PATCH",
      body: { name: "groceries" },
    });
  });

  it("records an Investment Category's name and this Month's Target", async () => {
    const { store } = clientFor();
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
  });

  it("records a kind change before saving the Category on its new side", async () => {
    const { store } = clientFor();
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
    const next = makeSnapshot({
      categories: [],
      investmentCategories: [{ id: "c1", name: "food", defaultTarget: 200, archived: false }],
    });
    mirrorFetchers(next);
    const { store } = clientFor();
    store.openCategory("c1", "expense");
    await store.saveCategory({ name: "food", cap: 150, defaultCap: 200, kind: "investment" });

    expect(store.categoryKind).toBe("investment");
    expect(loadMonthView).not.toHaveBeenCalled();
  });

  it("leaves the Category on its current side when the kind change fails", async () => {
    sendMutation.mockResolvedValueOnce({
      ok: false,
      error: "an investment category with that name already exists",
    });
    const { store } = clientFor();
    store.openCategory("c1", "expense");
    await store.saveCategory({ name: "food", cap: 150, defaultCap: 200, kind: "investment" });

    expect(sendMutation).toHaveBeenCalledTimes(1);
    expect(store.categoryKind).toBe("expense");
    expect(loadMonthView).not.toHaveBeenCalled();
  });

  it("does not record a kind change when the kind stays the same", async () => {
    const { store } = clientFor();
    store.openCategory("c1", "expense");
    await store.saveCategory({ name: "food", cap: 150, defaultCap: 200, kind: "expense" });

    expect(sendMutation).toHaveBeenCalledTimes(2);
    expect(sendMutation).toHaveBeenNthCalledWith(1, "/expense-categories/c1", {
      method: "PATCH",
      body: { name: "food", defaultLimit: 200 },
    });
  });

  it("closes the overlay once the Category save lands", async () => {
    const { store } = clientFor();
    store.openCategory("c1", "expense");
    store.openOverlay("edit-category");
    await store.saveCategory({ name: "groceries", cap: 250, defaultCap: 400 });

    expect(store.overlay).toBeNull();
  });

  it("refetches and keeps the reason on the open overlay when a later step fails", async () => {
    sendMutation.mockResolvedValueOnce({ ok: true });
    sendMutation.mockResolvedValueOnce({
      ok: false,
      error: "an investment category with that name already exists",
    });
    const next = makeSnapshot({
      categories: [],
      investmentCategories: [{ id: "c1", name: "food", defaultTarget: 300, archived: false }],
    });
    mirrorFetchers(next);
    const { store } = clientFor();
    store.openCategory("c1", "expense");
    store.openOverlay("edit-category");
    await store.saveCategory({ name: "coins", cap: 150, defaultCap: 200, kind: "investment" });

    expect(store.categoryKind).toBe("investment");
    expect(store.overlay).toBe("edit-category");
    expect(store.status).toBe("an investment category with that name already exists");
  });

  it("keeps the overlay open and says why a Category save failed", async () => {
    sendMutation.mockResolvedValue({
      ok: false,
      error: "an expense category with that name already exists",
    });
    const { store } = clientFor();
    store.openCategory("c1", "expense");
    store.openOverlay("edit-category");
    await store.saveCategory({ name: "groceries", cap: 250, defaultCap: 400 });

    expect(store.overlay).toBe("edit-category");
    expect(store.status).toBe("an expense category with that name already exists");
  });
});

describe("a loaded Month", () => {
  it("stays on a Category that changed kind", async () => {
    const next = makeSnapshot({
      categories: [],
      investmentCategories: [{ id: "c1", name: "food", defaultTarget: 200, archived: false }],
    });
    mirrorFetchers(next);
    const { store } = clientFor();
    store.openCategory("c1", "expense");
    await store.refresh({ year: 2026, month: 9 });

    expect(store.page).toBe("category");
    expect(store.categoryKind).toBe("investment");
  });

  it("returns to the Month when the Category is gone", async () => {
    const next = makeSnapshot({ categories: [], investmentCategories: [] });
    mirrorFetchers(next);
    const { store } = clientFor();
    store.openCategory("c1", "expense");
    await store.refresh({ year: 2026, month: 9 });

    expect(store.page).toBe("month");
  });

  it("stays on an archived Category", async () => {
    const next = makeSnapshot({
      categories: [],
      archivedCategories: [{ id: "c1", name: "food", defaultLimit: 300, archived: true }],
    });
    mirrorFetchers(next);
    const { store } = clientFor();
    store.openCategory("c1", "expense");
    await store.refresh({ year: 2026, month: 9 });

    expect(store.page).toBe("category");
    expect(store.categoryKind).toBe("expense");
  });

  it("owns the current Month without a store snapshot", () => {
    const { store, client } = clientFor();
    expect(store.month).toEqual({ year: 2026, month: 9 });
    expect(client.getQueryData<Feature[]>(queryKeys.features())?.length).toBeGreaterThan(0);
    expect(
      (store as { snapshot?: unknown }).snapshot,
    ).toBeUndefined();
  });
});

describe("opening Add", () => {
  it("does not remember an archived Category", () => {
    const { store } = clientFor(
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
    const { store } = clientFor();
    store.openCategory("c1", "expense");
    await store.setCategoryArchived(true);

    expect(sendMutation).toHaveBeenCalledWith("/categories/c1/archived", {
      method: "PATCH",
      body: { archived: true },
    });
  });
});

describe("reordering Categories", () => {
  it("records the full order and refetches categories", async () => {
    const { store } = clientFor();
    await store.reorderCategories("expense", ["c2", "c1"]);

    expect(sendMutation).toHaveBeenCalledWith("/category-order", {
      method: "PUT",
      body: { kind: "expense", ids: ["c2", "c1"] },
    });
    expect(fetchExpenseCategories).toHaveBeenCalled();
    expect(loadMonthView).not.toHaveBeenCalled();
  });
});

describe("a failed Category name", () => {
  it("does not record this Month's Limit or reload the Month", async () => {
    sendMutation.mockResolvedValueOnce({ ok: false, error: "Duplicate name." });
    const { store } = clientFor();
    store.openCategory("c1", "expense");
    await store.saveCategory({ name: "groceries", cap: 250, defaultCap: 400 });

    expect(sendMutation).toHaveBeenCalledTimes(1);
    expect(loadMonthView).not.toHaveBeenCalled();
    expect(store.status).toBe("Duplicate name.");
  });
});

describe("seedFromNetwork", () => {
  it("writes entity keys without a month-view key", () => {
    const { client, store } = clientFor();
    const next = makeSnapshot({
      categories: [{ id: "c9", name: "travel", defaultLimit: 100, archived: false }],
    });
    store.seedFromNetwork(next);
    expect(client.getQueryData<ExpenseCategory[]>(queryKeys.expenseCategories())?.[0]?.id).toBe(
      "c9",
    );
    expect(client.getQueryData(queryKeys.summary(next.month))).toBeDefined();
    expect(
      client.getQueriesData({ queryKey: ["month-view"] }),
    ).toEqual([]);
  });
});

describe("toggling a Feature", () => {
  it("refetches Features into the query cache", async () => {
    const { client, store } = clientFor();
    fetchFeatures.mockResolvedValue([
      { id: "limits", name: "Limits", enabled: false },
      { id: "income", name: "Income", enabled: true },
    ]);
    await store.mutate("/features/limits", { method: "PATCH", body: { enabled: false } });
    expect(fetchFeatures).toHaveBeenCalled();
    expect(client.getQueryData(queryKeys.features())).toEqual([
      { id: "limits", name: "Limits", enabled: false },
      { id: "income", name: "Income", enabled: true },
    ]);
  });
});
