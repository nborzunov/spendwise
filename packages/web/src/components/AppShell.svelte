<script lang="ts">
  import type { User } from "@finance-tracker/domain";
  import { QueryClient, QueryClientProvider } from "@tanstack/svelte-query";
  import Ticket from "./Ticket.svelte";
  import { createTicketStore } from "../lib/store.svelte";
  import type { MonthView } from "../lib/month-view";
  import { PersistQueryClientProvider } from "../lib/query-client";
  import { queryKeys } from "../lib/query-keys";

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

  function afterPersistRestore(): void {
    if (freshFromNetwork) {
      // Beat a stale IndexedDB restore with the Month we just fetched online.
      store.replaceView(initial);
      return;
    }
    const forMonth = queryClient.getQueryData<MonthView>(queryKeys.monthView(store.month));
    if (forMonth) {
      store.replaceView(forMonth);
      return;
    }
    const anyCached = queryClient
      .getQueriesData<MonthView>({ queryKey: ["month-view"] })
      .map(([, data]) => data)
      .find((view) => view !== undefined);
    if (anyCached) {
      store.replaceView(anyCached);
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
