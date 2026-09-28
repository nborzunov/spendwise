<script lang="ts">
  import Cmd from "./Cmd.svelte";
  import Dash from "./Dash.svelte";
  import Nav from "./Nav.svelte";
  import TxLine from "./TxLine.svelte";
  import { formatMonth, money } from "../lib/format";
  import { categoryPick, featureOn, investedIn, spentIn, visibleTx } from "../lib/ledger";
  import type { TicketStore } from "../lib/store.svelte";

  let { store }: { store: TicketStore } = $props();

  let s = $derived(store.snapshot);
  let investment = $derived(store.categoryKind === "investment");
  let category = $derived(
    investment
      ? (s.investmentCategories.find((entry) => entry.id === store.categoryId) ??
        s.archivedInvestmentCategories.find((entry) => entry.id === store.categoryId))
      : (s.categories.find((entry) => entry.id === store.categoryId) ??
        s.archivedCategories.find((entry) => entry.id === store.categoryId)),
  );

  $effect(() => {
    if (!category) {
      store.go("month");
    }
  });

  let capValue = $derived(
    investment
      ? (s.targets.find((entry) => entry.categoryId === store.categoryId)?.target ?? 0)
      : (s.limits.find((entry) => entry.categoryId === store.categoryId)?.limit ?? 0),
  );
  let used = $derived(
    investment ? investedIn(s, store.categoryId) : spentIn(s, store.categoryId),
  );
  let showCap = $derived(investment || featureOn(s, "limits"));
  let rows = $derived(visibleTx(s).filter((row) => row.categoryId === store.categoryId));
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
