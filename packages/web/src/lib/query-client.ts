import type { Month } from "@finance-tracker/domain";
import { createAsyncStoragePersister } from "@tanstack/query-async-storage-persister";
import { QueryClient } from "@tanstack/svelte-query";
import { PersistQueryClientProvider } from "@tanstack/svelte-query-persist-client";
import { get, set, del } from "idb-keyval";
import { queryKeys } from "./query-keys";

export { PersistQueryClientProvider };

export function createAppQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        gcTime: 1000 * 60 * 60 * 24,
        retry: 1,
        networkMode: "offlineFirst",
      },
    },
  });
}

/** IndexedDB persister for read-offline stale cache (Phase B). Offline writes stay out of scope. */
export function createPersister() {
  if (typeof indexedDB === "undefined") {
    return undefined;
  }
  return createAsyncStoragePersister({
    storage: {
      getItem: async (key) => (await get(key)) ?? null,
      setItem: async (key, value) => {
        await set(key, value);
      },
      removeItem: async (key) => {
        await del(key);
      },
    },
    key: "spendwise-query-cache",
  });
}

export function invalidateMonthMath(client: QueryClient, month: Month): Promise<void> {
  return client.invalidateQueries({ queryKey: queryKeys.summary(month) });
}

export function invalidateMonthLists(client: QueryClient, month: Month): Promise<void> {
  return Promise.all([
    client.invalidateQueries({ queryKey: queryKeys.expenses(month) }),
    client.invalidateQueries({ queryKey: queryKeys.investments(month) }),
    client.invalidateQueries({ queryKey: queryKeys.incomes(month) }),
    client.invalidateQueries({ queryKey: queryKeys.monthView(month) }),
    client.invalidateQueries({ queryKey: queryKeys.summary(month) }),
  ]).then(() => undefined);
}

export function invalidateCategories(client: QueryClient): Promise<void> {
  return Promise.all([
    client.invalidateQueries({ queryKey: queryKeys.expenseCategories() }),
    client.invalidateQueries({ queryKey: queryKeys.investmentCategories() }),
  ]).then(() => undefined);
}
