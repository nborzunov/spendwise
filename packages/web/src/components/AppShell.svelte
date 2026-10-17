<script lang="ts">
  import type { Month, User } from "@finance-tracker/domain";
  import { QueryClient, QueryClientProvider } from "@tanstack/svelte-query";
  import Ticket from "./Ticket.svelte";
  import { createTicketStore } from "../lib/store.svelte";
  import type { MonthView } from "../lib/month-view";
  import { PersistQueryClientProvider } from "../lib/query-client";
  import { queryKeys } from "../lib/query-keys";
  import { seedEntityCaches } from "../lib/queries";

  let {
    user,
    initial,
    freshFromNetwork = true,
    queryClient,
    persister,
  }: {
    user: User;
    initial: MonthView;
    /** When true, prefer the network Month over a restored IndexedDB cache. */
    freshFromNetwork?: boolean;
    queryClient: QueryClient;
    persister: ReturnType<typeof import("../lib/query-client").createPersister>;
  } = $props();

  // Mount once after sign-in; props are fixed for the ticket session.
  const store = createTicketStore(user, initial, queryClient);

  function monthFromSummaryCache(): Month | undefined {
    const forMonth = queryClient.getQueryData<{ month: Month }>(queryKeys.summary(store.month));
    if (forMonth?.month) {
      return forMonth.month;
    }
    const anySummary = queryClient
      .getQueriesData<{ month: Month }>({ queryKey: ["summary"] })
      .map(([, data]) => data?.month)
      .find((entry) => entry !== undefined);
    return anySummary;
  }

  function afterPersistRestore(): void {
    if (freshFromNetwork) {
      // Beat a stale IndexedDB restore with the Month we just fetched online.
      store.seedFromNetwork(initial);
      return;
    }
    const cachedMonth = monthFromSummaryCache();
    if (cachedMonth) {
      // Entity keys were restored by the persister; point the store at that Month.
      store.adoptCachedMonth(cachedMonth);
    } else {
      seedEntityCaches(queryClient, initial);
    }
  }
</script>

{#snippet ticket()}
  <Ticket {store} />
{/snippet}

{#if persister}
  <PersistQueryClientProvider
    client={queryClient}
    persistOptions={{ persister, maxAge: 1000 * 60 * 60 * 24 * 7 }}
    onSuccess={afterPersistRestore}
  >
    {@render ticket()}
  </PersistQueryClientProvider>
{:else}
  <QueryClientProvider client={queryClient}>
    {@render ticket()}
  </QueryClientProvider>
{/if}
