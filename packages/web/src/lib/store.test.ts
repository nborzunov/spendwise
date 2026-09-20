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
