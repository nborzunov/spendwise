<script lang="ts">
  import { categoriesInMonth } from "@finance-tracker/domain";
  import { createQuery } from "@tanstack/svelte-query";
  import Cmd from "./Cmd.svelte";
  import Dash from "./Dash.svelte";
  import Nav from "./Nav.svelte";
  import MonthHead from "./MonthHead.svelte";
  import Footer from "./Footer.svelte";
  import { fetchExpenseCategories, fetchInvestmentCategories, fetchSummary } from "../lib/api";
  import { money } from "../lib/format";
  import { featureOn, investedIn, spentIn } from "../lib/ledger";
  import { queryKeys } from "../lib/query-keys";
  import type { TicketStore } from "../lib/store.svelte";

  let { store }: { store: TicketStore } = $props();

  // Month screen owns its entity + summary queries; store.snapshot stays a mutation fallback.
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

  let s = $derived(store.snapshot);
  let limitsOn = $derived(featureOn(s, "limits"));
  let investmentsOn = $derived(featureOn(s, "investments"));
  let summary = $derived({
    limits: s.limits.length > 0 || !summaryQuery.data ? s.limits : summaryQuery.data.limits,
    targets: s.targets.length > 0 || !summaryQuery.data ? s.targets : summaryQuery.data.targets,
  });
  // Prefer the store Month view after mutations; fall back to query cache for first paint / offline.
  let expenseCategories = $derived(
    s.categories.length > 0 || !expenseCategoriesQuery.data
      ? s.categories
      : categoriesInMonth(expenseCategoriesQuery.data, s.expenses),
  );
  let investmentCategories = $derived(
    s.investmentCategories.length > 0 || !investmentCategoriesQuery.data
      ? s.investmentCategories
      : categoriesInMonth(investmentCategoriesQuery.data, s.investments),
  );

  function expenseAmount(categoryId: string): string {
    const cap = summary.limits.find((entry) => entry.categoryId === categoryId);
    return limitsOn && cap
      ? `${money(cap.spent)} / ${money(cap.limit)}`
      : money(spentIn(s, categoryId));
  }

  function investmentAmount(categoryId: string): string {
    const cap = summary.targets.find((entry) => entry.categoryId === categoryId);
    return cap
      ? `${money(cap.invested)} / ${money(cap.target)}`
      : money(investedIn(s, categoryId));
  }

  function expenseTone(categoryId: string): string {
    if (limitsOn && summary.limits.find((entry) => entry.categoryId === categoryId)?.overspend) {
      return "over";
    }
    return spentIn(s, categoryId) === 0 ? "idle" : "";
  }

  function investmentTone(categoryId: string): string {
    return investedIn(s, categoryId) === 0 ? "idle" : "";
  }

  let reordering = $state<"expense" | "investment" | null>(null);

  // Each move is computed from the list on screen, so a second click before the
  // first lands would build its order from a list the server has already changed.
  let moving = $state(false);

  async function move(kind: "expense" | "investment", index: number, delta: number): Promise<void> {
    if (moving) {
      return;
    }
    moving = true;
    try {
      // Same list the reorder rows render, so the clicked index matches what is on screen.
      const list = kind === "investment" ? investmentCategories : expenseCategories;
      const ids = list.map((category) => category.id);
      const swap = index + delta;
      [ids[index], ids[swap]] = [ids[swap], ids[index]];
      await store.reorderCategories(kind, ids);
    } finally {
      moving = false;
    }
  }
</script>

{#snippet reorderRow(kind: "expense" | "investment", name: string, index: number, last: number)}
  <p class="line">
    <span>{name}</span>
    <span class="moves">
      {#if index > 0}
        <Cmd label="Up" ariaLabel="Move {name} up" onclick={() => move(kind, index, -1)} />
      {/if}
      {#if index < last}
        <Cmd label="Down" ariaLabel="Move {name} down" onclick={() => move(kind, index, 1)} />
      {/if}
    </span>
  </p>
{/snippet}

<Nav {store} active="month" />
<MonthHead {store} />
<Dash />

<p class="line">
  <span class="muted">Expense</span>
  <span class="moves">
    {#if reordering === "expense"}
      <Cmd label="Done" onclick={() => (reordering = null)} />
    {:else}
      {#if expenseCategories.length > 1}
        <Cmd
          label="↑↓"
          ariaLabel="Reorder Expense Categories"
          onclick={() => (reordering = "expense")}
        />
      {/if}
      <Cmd
        label="Add"
        ariaLabel="Add Expense Category"
        onclick={() => store.openOverlay("new-expense-cat")}
      />
    {/if}
  </span>
</p>
{#if expenseCategories.length === 0}
  <p class="empty">No Expense Categories yet.</p>
{:else if reordering === "expense"}
  {#each expenseCategories as category, index (category.id)}
    {@render reorderRow("expense", category.name, index, expenseCategories.length - 1)}
  {/each}
{:else}
  {#each expenseCategories as category (category.id)}
    <button
      type="button"
      class="line row {expenseTone(category.id)}"
      onclick={() => store.openCategory(category.id, "expense")}
    >
      <span class:struck={category.archived}>{category.name}</span><span>{expenseAmount(category.id)}</span>
    </button>
  {/each}
{/if}

{#if investmentsOn}
  <Dash />
  <p class="line">
    <span class="muted">Investment</span>
    <span class="moves">
      {#if reordering === "investment"}
        <Cmd label="Done" onclick={() => (reordering = null)} />
      {:else}
        {#if investmentCategories.length > 1}
          <Cmd
            label="↑↓"
            ariaLabel="Reorder Investment Categories"
            onclick={() => (reordering = "investment")}
          />
        {/if}
        <Cmd
          label="Add"
          ariaLabel="Add Investment Category"
          onclick={() => store.openOverlay("new-investment-cat")}
        />
      {/if}
    </span>
  </p>
  {#if investmentCategories.length === 0}
    <p class="empty">No Investment Categories yet.</p>
  {:else if reordering === "investment"}
    {#each investmentCategories as category, index (category.id)}
      {@render reorderRow("investment", category.name, index, investmentCategories.length - 1)}
    {/each}
  {:else}
    {#each investmentCategories as category (category.id)}
      <button
        type="button"
        class="line row {investmentTone(category.id)}"
        onclick={() => store.openCategory(category.id, "investment")}
      >
        <span class:struck={category.archived}>{category.name}</span><span>{investmentAmount(category.id)}</span>
      </button>
    {/each}
  {/if}
{/if}

<Footer {store} />

{#if store.status}
  <p class="notice" role="status">{store.status}</p>
{/if}
