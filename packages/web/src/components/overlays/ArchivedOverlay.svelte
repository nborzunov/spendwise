<script lang="ts">
  import Dash from "../Dash.svelte";
  import OverlayTitle from "./OverlayTitle.svelte";
  import type { TicketStore } from "../../lib/store.svelte";

  let { store }: { store: TicketStore } = $props();

  let s = $derived(store.snapshot);
</script>

<OverlayTitle {store} title="ARCHIVED" />
<Dash />

{#if s.archivedCategories.length > 0}
  <p class="muted">Expense</p>
  {#each s.archivedCategories as category (category.id)}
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

{#if s.archivedInvestmentCategories.length > 0}
  <p class="muted">Investment</p>
  {#each s.archivedInvestmentCategories as category (category.id)}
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
