<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";
  import Dash from "../Dash.svelte";
  import OverlayTitle from "./OverlayTitle.svelte";
  import {
    expenseCategoriesQueryOptions,
    investmentCategoriesQueryOptions,
  } from "../../lib/queries";
  import type { TicketStore } from "../../lib/store.svelte";

  let { store }: { store: TicketStore } = $props();

  const expenseCategoriesQuery = createQuery(() => expenseCategoriesQueryOptions());
  const investmentCategoriesQuery = createQuery(() => investmentCategoriesQueryOptions());

  let archivedCategories = $derived(
    (expenseCategoriesQuery.data ?? []).filter((category) => category.archived),
  );
  let archivedInvestmentCategories = $derived(
    (investmentCategoriesQuery.data ?? []).filter((category) => category.archived),
  );
</script>

<OverlayTitle {store} title="ARCHIVED" />
<Dash />

{#if archivedCategories.length > 0}
  <p class="muted">Expense</p>
  {#each archivedCategories as category (category.id)}
    <button
      type="button"
      class="line row"
      aria-label={category.name}
      onclick={() => store.openCategory(category.id, "expense")}
    >
      <span>{category.name}</span><span></span>
    </button>
  {/each}
{/if}

{#if archivedInvestmentCategories.length > 0}
  <p class="muted">Investment</p>
  {#each archivedInvestmentCategories as category (category.id)}
    <button
      type="button"
      class="line row"
      aria-label={category.name}
      onclick={() => store.openCategory(category.id, "investment")}
    >
      <span>{category.name}</span><span></span>
    </button>
  {/each}
{/if}
