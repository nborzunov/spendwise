<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";
  import Cmd from "./Cmd.svelte";
  import Dash from "./Dash.svelte";
  import Nav from "./Nav.svelte";
  import MonthHead from "./MonthHead.svelte";
  import Footer from "./Footer.svelte";
  import TxLine from "./TxLine.svelte";
  import {
    fetchExpenseCategories,
    fetchExpenses,
    fetchIncomes,
    fetchInvestmentCategories,
    fetchInvestments,
  } from "../lib/api";
  import { monthLedgerRows, type TxRow } from "../lib/ledger";
  import { queryKeys } from "../lib/query-keys";
  import type { TicketStore } from "../lib/store.svelte";

  let { store }: { store: TicketStore } = $props();

  let s = $derived(store.snapshot);

  const expensesQuery = createQuery(() => ({
    queryKey: queryKeys.expenses(store.month),
    queryFn: () => fetchExpenses(store.month),
  }));
  const investmentsQuery = createQuery(() => ({
    queryKey: queryKeys.investments(store.month),
    queryFn: () => fetchInvestments(store.month),
  }));
  const incomesQuery = createQuery(() => ({
    queryKey: queryKeys.incomes(store.month),
    queryFn: () => fetchIncomes(store.month),
  }));
  const expenseCategoriesQuery = createQuery(() => ({
    queryKey: queryKeys.expenseCategories(),
    queryFn: () => fetchExpenseCategories(),
  }));
  const investmentCategoriesQuery = createQuery(() => ({
    queryKey: queryKeys.investmentCategories(),
    queryFn: () => fetchInvestmentCategories(),
  }));

  let rows = $derived.by((): TxRow[] => {
    if (
      !expensesQuery.data &&
      !investmentsQuery.data &&
      !incomesQuery.data
    ) {
      return monthLedgerRows(s);
    }
    return monthLedgerRows({
      ...s,
      expenses: expensesQuery.data ?? s.expenses,
      investments: investmentsQuery.data ?? s.investments,
      incomes: incomesQuery.data ?? s.incomes,
      categories: expenseCategoriesQuery.data
        ? expenseCategoriesQuery.data.filter((category) => !category.archived)
        : s.categories,
      investmentCategories: investmentCategoriesQuery.data
        ? investmentCategoriesQuery.data.filter((category) => !category.archived)
        : s.investmentCategories,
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
