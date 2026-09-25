<script lang="ts">
  import Cmd from "./Cmd.svelte";
  import Dash from "./Dash.svelte";
  import Nav from "./Nav.svelte";
  import MonthHead from "./MonthHead.svelte";
  import Footer from "./Footer.svelte";
  import { money } from "../lib/format";
  import { featureOn, investedIn, spentIn } from "../lib/ledger";
  import type { TicketStore } from "../lib/store.svelte";

  let { store }: { store: TicketStore } = $props();

  let s = $derived(store.snapshot);
  let limitsOn = $derived(featureOn(s, "limits"));
  let investmentsOn = $derived(featureOn(s, "investments"));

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
</script>

<Nav {store} active="month" />
<MonthHead {store} />
<Dash />

<p class="line">
  <span class="muted">Expense</span>
  <Cmd label="Add" ariaLabel="Add Expense Category" onclick={() => store.openOverlay("new-expense-cat")} />
</p>
{#if s.categories.length === 0}
  <p class="empty">No Expense Categories yet.</p>
{:else}
  {#each s.categories as category (category.id)}
    <button type="button" class="line row" onclick={() => store.openCategory(category.id, "expense")}>
      <span>{category.name}</span><span>{expenseAmount(category.id)}</span>
    </button>
  {/each}
{/if}

{#if investmentsOn}
  <Dash />
  <p class="line">
    <span class="muted">Investment</span>
    <Cmd
      label="Add"
      ariaLabel="Add Investment Category"
      onclick={() => store.openOverlay("new-investment-cat")}
    />
  </p>
  {#if s.investmentCategories.length === 0}
    <p class="empty">No Investment Categories yet.</p>
  {:else}
    {#each s.investmentCategories as category (category.id)}
      <button
        type="button"
        class="line row"
        onclick={() => store.openCategory(category.id, "investment")}
      >
        <span>{category.name}</span><span>{investmentAmount(category.id)}</span>
      </button>
    {/each}
  {/if}
{/if}

<Footer {store} />

{#if store.status}
  <p class="notice" role="status">{store.status}</p>
{/if}
