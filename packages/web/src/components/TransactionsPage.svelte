<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";
  import Cmd from "./Cmd.svelte";
  import Dash from "./Dash.svelte";
  import Nav from "./Nav.svelte";
  import MonthHead from "./MonthHead.svelte";
  import Footer from "./Footer.svelte";
  import TxLine from "./TxLine.svelte";
  import { monthLedgerRows, type TxRow } from "../lib/ledger";
  import {
    expenseCategoriesQueryOptions,
    expensesQueryOptions,
    incomesQueryOptions,
    investmentCategoriesQueryOptions,
    investmentsQueryOptions,
  } from "../lib/queries";
  import type { TicketStore } from "../lib/store.svelte";
  import { emptyMonthView } from "../lib/month-view";

  let { store }: { store: TicketStore } = $props();

  const expensesQuery = createQuery(() => expensesQueryOptions(store.month));
  const investmentsQuery = createQuery(() => investmentsQueryOptions(store.month));
  const incomesQuery = createQuery(() => incomesQueryOptions(store.month));
  const expenseCategoriesQuery = createQuery(() => expenseCategoriesQueryOptions());
  const investmentCategoriesQuery = createQuery(() => investmentCategoriesQueryOptions());

  let rows = $derived.by((): TxRow[] => {
    const base = emptyMonthView(store.user.timezone);
    return monthLedgerRows({
      ...base,
      month: store.month,
      expenses: expensesQuery.data ?? [],
      investments: investmentsQuery.data ?? [],
      incomes: incomesQuery.data ?? [],
      categories: (expenseCategoriesQuery.data ?? []).filter((category) => !category.archived),
      investmentCategories: (investmentCategoriesQuery.data ?? []).filter(
        (category) => !category.archived,
      ),
    });
  });
</script>

<Nav {store} active="transactions" />
<MonthHead {store} title="TRANSACTIONS" />
<Dash />

{#if rows.length === 0}
  <div class="empty">
    <p>No Transactions.</p>
    <Cmd label="Add" onclick={() => store.openAdd()} />
  </div>
{:else}
  {#each rows as row (row.kind + ":" + row.id)}
    <TxLine {store} {row} />
  {/each}
{/if}

<Footer {store} />

{#if store.status}
  <p class="notice" role="status">{store.status}</p>
{/if}
