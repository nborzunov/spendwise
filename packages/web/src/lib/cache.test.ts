import { QueryClient } from "@tanstack/svelte-query";
import { describe, expect, it } from "vitest";
import {
  patchMutationIntoCache,
  removeTransactionFromCache,
  viewFromQueryCache,
} from "./cache";
import { queryKeys } from "./query-keys";

const month = { year: 2026, month: 9 };

function seedClient(): QueryClient {
  const client = new QueryClient();
  client.setQueryData(queryKeys.summary(month), {
    month,
    opening: 100,
    remainder: -10,
    closing: 90,
    canSetOpening: false,
    openingSet: true,
    limits: [{ categoryId: "c1", limit: 300, spent: 10, overspend: false }],
    targets: [],
  });
  client.setQueryData(queryKeys.expenseCategories(), [
    { id: "c1", name: "food", defaultLimit: 300, archived: false },
  ]);
  client.setQueryData(queryKeys.investmentCategories(), []);
  client.setQueryData(queryKeys.expenses(month), [
    { id: "e1", categoryId: "c1", amount: 10, date: "2026-09-04", description: "old" },
  ]);
  client.setQueryData(queryKeys.investments(month), []);
  client.setQueryData(queryKeys.incomes(month), []);
  client.setQueryData(queryKeys.features(), [{ id: "limits", name: "Limits", enabled: true }]);
  client.setQueryData(queryKeys.recurrentIncome(), null);
  return client;
}

describe("mutation cache patches", () => {
  it("upserts an Expense from the mutation body into Month and Category lists", () => {
    const client = seedClient();
    patchMutationIntoCache(client, month, {
      expense: {
        id: "e2",
        categoryId: "c1",
        amount: 80,
        date: "2026-09-05",
        description: "lidl",
      },
    });
    expect(client.getQueryData(queryKeys.expenses(month))).toEqual([
      { id: "e1", categoryId: "c1", amount: 10, date: "2026-09-04", description: "old" },
      { id: "e2", categoryId: "c1", amount: 80, date: "2026-09-05", description: "lidl" },
    ]);
    expect(client.getQueryData(queryKeys.expenses(month, "c1"))).toEqual([
      { id: "e2", categoryId: "c1", amount: 80, date: "2026-09-05", description: "lidl" },
    ]);
  });

  it("does not leave an Expense dated outside this Month in the Month list", () => {
    const client = seedClient();
    patchMutationIntoCache(client, month, {
      expense: {
        id: "e1",
        categoryId: "c1",
        amount: 10,
        date: "2026-10-01",
        description: "old",
      },
    });
    expect(client.getQueryData(queryKeys.expenses(month))).toEqual([]);
  });

  it("removes a deleted Expense from the Month list", () => {
    const client = seedClient();
    removeTransactionFromCache(client, month, "expense", "e1", "c1");
    expect(client.getQueryData(queryKeys.expenses(month))).toEqual([]);
  });

  it("rebuilds a Month view from entity + summary caches", () => {
    const client = seedClient();
    const view = viewFromQueryCache(client, month);
    expect(view?.expenses).toHaveLength(1);
    expect(view?.opening).toBe(100);
    expect(view?.categories[0]?.name).toBe("food");
  });
});
