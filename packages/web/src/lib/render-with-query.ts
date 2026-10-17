import type { User } from "@finance-tracker/domain";
import { QueryClient } from "@tanstack/svelte-query";
import { render } from "@testing-library/svelte";
import type { Component } from "svelte";
import TestQueryHost from "../components/TestQueryHost.svelte";
import type { MonthView } from "./month-view";
import { createTicketStore, type TicketStore } from "./store.svelte";

export function renderWithQuery(
  Page: Component<Record<string, unknown>>,
  user: User,
  view: MonthView,
  componentProps: Record<string, unknown> = {},
  configure?: (store: TicketStore) => void,
) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const store = createTicketStore(user, view, client);
  configure?.(store);
  const result = render(TestQueryHost, {
    props: {
      client,
      Component: Page,
      componentProps: { store, ...componentProps },
    },
  });
  return { store, client, ...result };
}
