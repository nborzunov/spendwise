<script lang="ts">
  import type { Component } from "svelte";
  import { QueryClientProvider, type QueryClient } from "@tanstack/svelte-query";

  let {
    client,
    Component: Page,
    componentProps,
  }: {
    client: QueryClient;
    Component: Component<Record<string, unknown>>;
    componentProps: Record<string, unknown>;
  } = $props();
</script>

<QueryClientProvider {client}>
  <Page {...componentProps} />
</QueryClientProvider>
