import { createAsyncStoragePersister } from "@tanstack/query-async-storage-persister";
import { QueryClient } from "@tanstack/svelte-query";
import { PersistQueryClientProvider } from "@tanstack/svelte-query-persist-client";
import { get, set, del } from "idb-keyval";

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
