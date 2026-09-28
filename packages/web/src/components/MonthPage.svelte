<script lang="ts">
  import Cmd from "./Cmd.svelte";
  import Dash from "./Dash.svelte";
  import Nav from "./Nav.svelte";
  import MonthHead from "./MonthHead.svelte";
  import Footer from "./Footer.svelte";
  import { money } from "../lib/format";
  import { featureOn, hiddenArchived, investedIn, spentIn } from "../lib/ledger";
  import type { TicketStore } from "../lib/store.svelte";

  let { store }: { store: TicketStore } = $props();

  let s = $derived(store.snapshot);
  let limitsOn = $derived(featureOn(s, "limits"));
  let investmentsOn = $derived(featureOn(s, "investments"));
  let hiddenExpense = $derived(hiddenArchived(s.categories, s.archivedCategories));
  let hiddenInvestment = $derived(
    hiddenArchived(s.investmentCategories, s.archivedInvestmentCategories),
  );

  function expenseAmount(categoryId: string): string {
    const cap = s.limits.find((entry) => entry.categoryId === categoryId);
    return limitsOn && cap
      ? `${money(cap.spent)} / ${money(cap.limit)}`
      : money(spentIn(s, categoryId));
  }

  function investmentAmount(categoryId: string): string {
    const cap = s.targets.find((entry) => entry.categoryId === categoryId);
    return cap
      ? `${money(cap.invested)} / ${money(cap.target)}`
      : money(investedIn(s, categoryId));
  }

  function expenseTone(categoryId: string): string {
    if (limitsOn && s.limits.find((entry) => entry.categoryId === categoryId)?.overspend) {
      return "over";
    }
    return spentIn(s, categoryId) === 0 ? "idle" : "";
  }

  function investmentTone(categoryId: string): string {
    return investedIn(s, categoryId) === 0 ? "idle" : "";
  }

  let reordering = $state<"expense" | "investment" | null>(null);

  function categoriesOf(kind: "expense" | "investment") {
    return kind === "investment" ? s.investmentCategories : s.categories;
  }

  // Each move is computed from the list on screen, so a second click before the
  // first lands would build its order from a list the server has already changed.
  let moving = $state(false);

  async function move(kind: "expense" | "investment", index: number, delta: number): Promise<void> {
    if (moving) {
      return;
    }
    moving = true;
    try {
      const ids = categoriesOf(kind).map((category) => category.id);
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
      {#if s.categories.length > 1}
        <Cmd
          label="Reorder"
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
{#if s.categories.length === 0 && hiddenExpense.length === 0}
  <p class="empty">No Expense Categories yet.</p>
{:else if reordering === "expense"}
  {#each s.categories as category, index (category.id)}
    {@render reorderRow("expense", category.name, index, s.categories.length - 1)}
  {/each}
{:else}
  {#each s.categories as category (category.id)}
    <button
      type="button"
      class="line row {expenseTone(category.id)}"
      onclick={() => store.openCategory(category.id, "expense")}
    >
      <span>{category.name}</span><span>{expenseAmount(category.id)}</span>
    </button>
  {/each}
  {#if hiddenExpense.length > 0}
    <p class="muted">Archived</p>
    {#each hiddenExpense as category (category.id)}
      <button
        type="button"
        class="line row idle"
        aria-label={category.name}
        onclick={() => store.openCategory(category.id, "expense")}
      >
        <span>{category.name}</span><span></span>
      </button>
    {/each}
  {/if}
{/if}

{#if investmentsOn}
  <Dash />
  <p class="line">
    <span class="muted">Investment</span>
    <span class="moves">
      {#if reordering === "investment"}
        <Cmd label="Done" onclick={() => (reordering = null)} />
      {:else}
        {#if s.investmentCategories.length > 1}
          <Cmd
            label="Reorder"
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
  {#if s.investmentCategories.length === 0 && hiddenInvestment.length === 0}
    <p class="empty">No Investment Categories yet.</p>
  {:else if reordering === "investment"}
    {#each s.investmentCategories as category, index (category.id)}
      {@render reorderRow("investment", category.name, index, s.investmentCategories.length - 1)}
    {/each}
  {:else}
    {#each s.investmentCategories as category (category.id)}
      <button
        type="button"
        class="line row {investmentTone(category.id)}"
        onclick={() => store.openCategory(category.id, "investment")}
      >
        <span>{category.name}</span><span>{investmentAmount(category.id)}</span>
      </button>
    {/each}
    {#if hiddenInvestment.length > 0}
      <p class="muted">Archived</p>
      {#each hiddenInvestment as category (category.id)}
        <button
          type="button"
          class="line row idle"
          aria-label={category.name}
          onclick={() => store.openCategory(category.id, "investment")}
        >
          <span>{category.name}</span><span></span>
        </button>
      {/each}
    {/if}
  {/if}
{/if}

<Footer {store} />

{#if store.status}
  <p class="notice" role="status">{store.status}</p>
{/if}
