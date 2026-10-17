<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";
  import Dash from "./Dash.svelte";
  import { money } from "../lib/format";
  import { featureOn } from "../lib/ledger";
  import {
    expensesQueryOptions,
    featuresQueryOptions,
    incomesQueryOptions,
    summaryQueryOptions,
  } from "../lib/queries";
  import type { TicketStore } from "../lib/store.svelte";

  let { store }: { store: TicketStore } = $props();

  const featuresQuery = createQuery(() => featuresQueryOptions());
  const expensesQuery = createQuery(() => expensesQueryOptions(store.month));
  const incomesQuery = createQuery(() => incomesQueryOptions(store.month));
  const summaryQuery = createQuery(() => summaryQueryOptions(store.month));

  let features = $derived(featuresQuery.data ?? []);
  let incomeOn = $derived(featureOn(features, "income"));
  let cashOn = $derived(featureOn(features, "cash"));
  let spent = $derived((expensesQuery.data ?? []).reduce((sum, expense) => sum + expense.amount, 0));
  let incomeTotal = $derived((incomesQuery.data ?? []).reduce((sum, income) => sum + income.amount, 0));
  let closing = $derived(summaryQuery.data?.closing ?? 0);
</script>

<Dash double />
<div class="foot">
  {#if incomeOn}
    <p class="line"><span>Income / Spent</span><span>{money(incomeTotal)} / {money(spent)}</span></p>
    <p class="line"><span>Saved</span><span>{money(incomeTotal - spent)}</span></p>
  {:else}
    <p class="line"><span>Spent</span><span>{money(spent)}</span></p>
  {/if}
  {#if cashOn}
    <p class="line total"><span>Closing</span><span>{money(closing)}</span></p>
  {/if}
</div>
