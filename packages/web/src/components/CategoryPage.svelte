<script lang="ts">
  import type { Expense, Investment } from "@finance-tracker/domain";
  import { createQuery } from "@tanstack/svelte-query";
  import Cmd from "./Cmd.svelte";
  import Dash from "./Dash.svelte";
  import Nav from "./Nav.svelte";
  import TxLine from "./TxLine.svelte";
  import {
    fetchExpenseCategories,
    fetchExpenses,
    fetchInvestmentCategories,
    fetchInvestments,
    fetchSummary,
  } from "../lib/api";
  import { formatMonth, money } from "../lib/format";
  import { categoryPick, featureOn, type TxRow } from "../lib/ledger";
  import { queryKeys } from "../lib/query-keys";
  import type { TicketStore } from "../lib/store.svelte";

  let { store }: { store: TicketStore } = $props();

  let s = $derived(store.snapshot);
  let investment = $derived(store.categoryKind === "investment");

  const summaryQuery = createQuery(() => ({
    queryKey: queryKeys.summary(store.month),
    queryFn: () => fetchSummary(store.month),
  }));
  const expenseCategoriesQuery = createQuery(() => ({
    queryKey: queryKeys.expenseCategories(),
    queryFn: () => fetchExpenseCategories(),
  }));
  const investmentCategoriesQuery = createQuery(() => ({
    queryKey: queryKeys.investmentCategories(),
    queryFn: () => fetchInvestmentCategories(),
  }));
  const expensesQuery = createQuery(() => ({
    queryKey: queryKeys.expenses(store.month, store.categoryId),
    queryFn: () => fetchExpenses(store.month, store.categoryId),
    enabled: store.categoryKind === "expense",
  }));
  const investmentsQuery = createQuery(() => ({
    queryKey: queryKeys.investments(store.month, store.categoryId),
    queryFn: () => fetchInvestments(store.month, store.categoryId),
    enabled: store.categoryKind === "investment",
  }));

  let category = $derived(
    investment
      ? ((investmentCategoriesQuery.data ?? [
          ...s.investmentCategories,
          ...s.archivedInvestmentCategories,
        ]).find((entry) => entry.id === store.categoryId) ??
        s.investmentCategories.find((entry) => entry.id === store.categoryId) ??
        s.archivedInvestmentCategories.find((entry) => entry.id === store.categoryId))
      : ((expenseCategoriesQuery.data ?? [...s.categories, ...s.archivedCategories]).find(
          (entry) => entry.id === store.categoryId,
        ) ??
        s.categories.find((entry) => entry.id === store.categoryId) ??
        s.archivedCategories.find((entry) => entry.id === store.categoryId)),
  );

  $effect(() => {
    if (!category) {
      store.go("month");
    }
  });

  let summary = $derived(summaryQuery.data ?? {
    limits: s.limits,
    targets: s.targets,
  });
  let capValue = $derived(
    investment
      ? (summary.targets.find((entry) => entry.categoryId === store.categoryId)?.target ?? 0)
      : (summary.limits.find((entry) => entry.categoryId === store.categoryId)?.limit ?? 0),
  );
  let used = $derived(
    investment
      ? (summary.targets.find((entry) => entry.categoryId === store.categoryId)?.invested ??
        (investmentsQuery.data ?? s.investments.filter((row) => row.categoryId === store.categoryId))
          .reduce((sum, row) => sum + row.amount, 0))
      : (summary.limits.find((entry) => entry.categoryId === store.categoryId)?.spent ??
        (expensesQuery.data ?? s.expenses.filter((row) => row.categoryId === store.categoryId)).reduce(
          (sum, row) => sum + row.amount,
          0,
        )),
  );
  let showCap = $derived(investment || featureOn(s, "limits"));

  function toRows(kind: "expense" | "investment", items: Expense[] | Investment[], mark: string): TxRow[] {
    return items.map((item) => ({
      id: item.id,
      kind,
      categoryId: item.categoryId,
      date: item.date,
      description: item.description,
      amount: item.amount,
      mark,
    }));
  }

  let rows = $derived(
    (investment
      ? toRows(
          "investment",
          investmentsQuery.data ??
            s.investments.filter((row) => row.categoryId === store.categoryId),
          category?.name ?? "Category",
        )
      : toRows(
          "expense",
          expensesQuery.data ?? s.expenses.filter((row) => row.categoryId === store.categoryId),
          category?.name ?? "Category",
        )
    ).toSorted((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()),
  );
</script>

{#if category}
  <Nav {store} active="month" />
  <p class="brand">{investment ? "INVESTMENT" : "EXPENSE"}</p>
  <h1>{category.name}</h1>
  <p class="line">
    <span class="muted">
      {formatMonth(s.month)}{showCap ? ` · ${money(used)} / ${money(capValue)}` : ` · ${money(used)}`}
    </span>
    <span class="moves">
      <Cmd label="Edit" ariaLabel="Edit Category" onclick={() => store.openOverlay("edit-category")} />
      {#if category.archived}
        <Cmd label="Restore" onclick={() => store.setCategoryArchived(false)} />
      {:else}
        <Cmd label="Archive" onclick={() => store.setCategoryArchived(true)} />
      {/if}
    </span>
  </p>
  <Dash />

  {#if rows.length === 0}
    <p class="empty">No Transactions.</p>
  {:else}
    {#each rows as row (row.kind + ":" + row.id)}
      <TxLine {store} {row} />
    {/each}
  {/if}
  <Dash />
  {#if !category.archived}
    <Cmd
      label="Add"
      onclick={() => store.openAdd(categoryPick(store.categoryId, store.categoryKind))}
    />
  {/if}

  {#if store.status}
    <p class="notice" role="status">{store.status}</p>
  {/if}
{/if}
