// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LedgerSnapshot, User } from "@finance-tracker/domain";

const loadLedger = vi.fn();
const sendMutation = vi.fn();
vi.mock("./api", () => ({
  loadLedger: (...args: unknown[]) => loadLedger(...args),
  sendMutation: (...args: unknown[]) => sendMutation(...args),
}));

const { createTicketStore } = await import("./store.svelte");

const user: User = { id: "u1", email: "ada@example.com", timezone: "UTC" };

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
  loadLedger.mockReset();
  sendMutation.mockReset();
  loadLedger.mockResolvedValue(makeSnapshot());
  sendMutation.mockResolvedValue({ ok: true });
});

describe("mutate", () => {
  it("clears the overlay and refreshes on success", async () => {
    const store = createTicketStore(user, makeSnapshot());
    store.openOverlay("recurrent");
    const ok = await store.mutate("/recurrent-income", { method: "DELETE" });
    expect(ok).toBe(true);
    expect(store.overlay).toBeNull();
    expect(loadLedger).toHaveBeenCalledTimes(1);
    expect(store.status).toBe("");
  });

  it("sets the status and does not refresh on failure", async () => {
    sendMutation.mockResolvedValue({ ok: false, error: "Nope." });
    const store = createTicketStore(user, makeSnapshot());
    store.openOverlay("recurrent");
    const ok = await store.mutate("/recurrent-income", { method: "DELETE" });
    expect(ok).toBe(false);
    expect(store.status).toBe("Nope.");
    expect(store.overlay).toBe("recurrent");
    expect(loadLedger).not.toHaveBeenCalled();
  });
});

describe("saveCategory deferRefresh two-step", () => {
  it("patches the Expense Category then its Month Limit, refreshing once", async () => {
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
    expect(loadLedger).toHaveBeenCalledTimes(1);
  });

  it("skips the Month Limit patch when the Limits feature is off", async () => {
    const snapshot = makeSnapshot({
      features: [{ id: "limits", name: "Limits", enabled: false }],
    });
    loadLedger.mockResolvedValue(snapshot);
    const store = createTicketStore(user, snapshot);
    store.openCategory("c1", "expense");
    await store.saveCategory({ name: "groceries", cap: 250, defaultCap: 400 });

    expect(sendMutation).toHaveBeenCalledTimes(1);
    expect(sendMutation).toHaveBeenCalledWith("/expense-categories/c1", {
      method: "PATCH",
      body: { name: "groceries" },
    });
    expect(loadLedger).toHaveBeenCalledTimes(1);
  });

  it("patches the Investment Category then its Month Target", async () => {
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
    expect(loadLedger).toHaveBeenCalledTimes(1);
  });

  it("changes the kind first, then saves the Category on its new side", async () => {
    loadLedger.mockResolvedValue(
      makeSnapshot({
        categories: [],
        investmentCategories: [{ id: "c1", name: "food", defaultTarget: 200, archived: false }],
      }),
    );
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
    expect(store.categoryKind).toBe("investment");
    expect(loadLedger).toHaveBeenCalledTimes(1);
  });

  it("leaves the Category where it was when the kind change fails", async () => {
    sendMutation.mockResolvedValueOnce({ ok: false, error: "an investment category with that name already exists" });
    const store = createTicketStore(user, makeSnapshot());
    store.openCategory("c1", "expense");
    await store.saveCategory({ name: "food", cap: 150, defaultCap: 200, kind: "investment" });

    expect(sendMutation).toHaveBeenCalledTimes(1);
    expect(store.categoryKind).toBe("expense");
    expect(loadLedger).not.toHaveBeenCalled();
  });

  it("does not touch the kind route when the kind is unchanged", async () => {
    const store = createTicketStore(user, makeSnapshot());
    store.openCategory("c1", "expense");
    await store.saveCategory({ name: "food", cap: 150, defaultCap: 200, kind: "expense" });

    expect(sendMutation).toHaveBeenCalledTimes(2);
    expect(sendMutation).toHaveBeenNthCalledWith(1, "/expense-categories/c1", {
      method: "PATCH",
      body: { name: "food", defaultLimit: 200 },
    });
  });

  it("closes the overlay once the whole save lands", async () => {
    const store = createTicketStore(user, makeSnapshot());
    store.openCategory("c1", "expense");
    store.openOverlay("edit-category");
    await store.saveCategory({ name: "groceries", cap: 250, defaultCap: 400 });

    expect(store.overlay).toBeNull();
  });

  it("reloads when a kind change landed but a later step did not", async () => {
    sendMutation.mockResolvedValueOnce({ ok: true });
    sendMutation.mockResolvedValueOnce({ ok: false, error: "an investment category with that name already exists" });
    loadLedger.mockResolvedValue(
      makeSnapshot({
        categories: [],
        investmentCategories: [{ id: "c1", name: "food", defaultTarget: 300, archived: false }],
      }),
    );
    const store = createTicketStore(user, makeSnapshot());
    store.openCategory("c1", "expense");
    store.openOverlay("edit-category");
    await store.saveCategory({ name: "coins", cap: 150, defaultCap: 200, kind: "investment" });

    expect(loadLedger).toHaveBeenCalledTimes(1);
    expect(store.categoryKind).toBe("investment");
    expect(store.overlay).toBe("edit-category");
    expect(store.status).toBe("an investment category with that name already exists");
  });

  it("keeps the overlay open so the User can see why a save failed", async () => {
    sendMutation.mockResolvedValue({ ok: false, error: "an expense category with that name already exists" });
    const store = createTicketStore(user, makeSnapshot());
    store.openCategory("c1", "expense");
    store.openOverlay("edit-category");
    await store.saveCategory({ name: "groceries", cap: 250, defaultCap: 400 });

    expect(store.overlay).toBe("edit-category");
    expect(store.status).toBe("an expense category with that name already exists");
  });
});

describe("refresh on the Category page", () => {
  it("follows a Category that changed kind instead of leaving the page", async () => {
    loadLedger.mockResolvedValue(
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

  it("goes back to the Month when the Category is gone entirely", async () => {
    loadLedger.mockResolvedValue(makeSnapshot({ categories: [], investmentCategories: [] }));
    const store = createTicketStore(user, makeSnapshot());
    store.openCategory("c1", "expense");
    await store.refresh({ year: 2026, month: 9 });

    expect(store.page).toBe("month");
  });

  it("stays on an archived Category that left the Month list", async () => {
    loadLedger.mockResolvedValue(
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

describe("openAdd", () => {
  it("does not select an archived Category", () => {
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

describe("setCategoryArchived", () => {
  it("patches archived on the open Category", async () => {
    const store = createTicketStore(user, makeSnapshot());
    store.openCategory("c1", "expense");
    await store.setCategoryArchived(true);

    expect(sendMutation).toHaveBeenCalledWith("/categories/c1/archived", {
      method: "PATCH",
      body: { archived: true },
    });
  });
});

describe("reorderCategories", () => {
  it("puts the whole order on the wire", async () => {
    const store = createTicketStore(user, makeSnapshot());
    await store.reorderCategories("expense", ["c2", "c1"]);

    expect(sendMutation).toHaveBeenCalledWith("/category-order", {
      method: "PUT",
      body: { kind: "expense", ids: ["c2", "c1"] },
    });
    expect(loadLedger).toHaveBeenCalledTimes(1);
  });
});

describe("saveCategory failures", () => {
  it("aborts the second step and does not refresh when the first patch fails", async () => {
    sendMutation.mockResolvedValueOnce({ ok: false, error: "Duplicate name." });
    const store = createTicketStore(user, makeSnapshot());
    store.openCategory("c1", "expense");
    await store.saveCategory({ name: "groceries", cap: 250, defaultCap: 400 });

    expect(sendMutation).toHaveBeenCalledTimes(1);
    expect(loadLedger).not.toHaveBeenCalled();
    expect(store.status).toBe("Duplicate name.");
  });
});
