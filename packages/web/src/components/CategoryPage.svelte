<script lang="ts">
  import type { Expense, Investment } from "@finance-tracker/domain";
  import { createQuery } from "@tanstack/svelte-query";
  import Cmd from "./Cmd.svelte";
  import Dash from "./Dash.svelte";
  import Nav from "./Nav.svelte";
  import TxLine from "./TxLine.svelte";
  import { formatMonth, money } from "../lib/format";
  import { categoryPick, featureOn, type TxRow } from "../lib/ledger";
  import {
    expenseCategoriesQueryOptions,
    expensesQueryOptions,
    featuresQueryOptions,
    investmentCategoriesQueryOptions,
    investmentsQueryOptions,
    summaryQueryOptions,
  } from "../lib/queries";
  import type { TicketStore } from "../lib/store.svelte";

  let { store }: { store: TicketStore } = $props();

  const summaryQuery = createQuery(() => summaryQueryOptions(store.month));
  const expenseCategoriesQuery = createQuery(() => expenseCategoriesQueryOptions());
  const investmentCategoriesQuery = createQuery(() => investmentCategoriesQueryOptions());
  const featuresQuery = createQuery(() => featuresQueryOptions());
  // Month-wide keys match bootstrap seed + mutation patches; filter to this Category.
  const expensesQuery = createQuery(() => expensesQueryOptions(store.month));
  const investmentsQuery = createQuery(() => investmentsQueryOptions(store.month));

  // Resolve from either list so a kind change does not bounce to Month before
  // followLoadedCategory updates store.categoryKind.
  let categoriesReady = $derived(
    expenseCategoriesQuery.data !== undefined && investmentCategoriesQuery.data !== undefined,
  );
  let category = $derived(
    expenseCategoriesQuery.data?.find((entry) => entry.id === store.categoryId) ??
      investmentCategoriesQuery.data?.find((entry) => entry.id === store.categoryId),
  );
  let investment = $derived(
    Boolean(investmentCategoriesQuery.data?.some((entry) => entry.id === store.categoryId)) &&
      !Boolean(expenseCategoriesQuery.data?.some((entry) => entry.id === store.categoryId)),
  );

  $effect(() => {
    if (categoriesReady && !category) {
      store.go("month");
    }
  });

  let summary = $derived(summaryQuery.data ?? { limits: [], targets: [] });
  let capValue = $derived(
    investment
      ? (summary.targets.find((entry) => entry.categoryId === store.categoryId)?.target ?? 0)
      : (summary.limits.find((entry) => entry.categoryId === store.categoryId)?.limit ?? 0),
  );
  let categoryExpenses = $derived(
    (expensesQuery.data ?? []).filter((row) => row.categoryId === store.categoryId),
  );
  let categoryInvestments = $derived(
    (investmentsQuery.data ?? []).filter((row) => row.categoryId === store.categoryId),
  );
  let used = $derived(
    investment
      ? (summary.targets.find((entry) => entry.categoryId === store.categoryId)?.invested ??
        categoryInvestments.reduce((sum, row) => sum + row.amount, 0))
      : (summary.limits.find((entry) => entry.categoryId === store.categoryId)?.spent ??
        categoryExpenses.reduce((sum, row) => sum + row.amount, 0)),
  );
  let showCap = $derived(investment || featureOn(featuresQuery.data ?? [], "limits"));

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
      ? toRows("investment", categoryInvestments, category?.name ?? "Category")
      : toRows("expense", categoryExpenses, category?.name ?? "Category")
    )
      .slice()
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()),
  );
</script>

{#if category}
  <Nav {store} active="month" />
  <p class="brand">{investment ? "INVESTMENT" : "EXPENSE"}</p>
  <h1>{category.name}</h1>
  <p class="line">
    <span class="muted">
      {formatMonth(store.month)}{showCap ? ` · ${money(used)} / ${money(capValue)}` : ` · ${money(used)}`}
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
