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
      ? s.investmentCategories.find((entry) => entry.id === store.categoryId)
      : s.categories.find((entry) => entry.id === store.categoryId),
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
  let capLabel = $derived(investment ? "This Month's Target" : "This Month's Limit");
  let defaultLabel = $derived(investment ? "Default Target" : "Default Limit");
  let defaultCapValue = $derived(
    category && "defaultTarget" in category ? category.defaultTarget : (category?.defaultLimit ?? 0),
  );
  let rows = $derived(visibleTx(s).filter((row) => row.categoryId === store.categoryId));

  let form: HTMLFormElement;

  function onSubmit(event: SubmitEvent): void {
    event.preventDefault();
    const data = new FormData(form);
    void store.saveCategory({
      name: String(data.get("name") ?? ""),
      cap: Number(data.get("cap") ?? 0),
      defaultCap: Number(data.get("defaultCap") ?? 0),
    });
  }
</script>

{#if category}
  <Nav {store} active="month" />
  <p class="brand">{investment ? "INVESTMENT" : "EXPENSE"}</p>
  <h1>{category.name}</h1>
  <p class="muted" style="text-align: center">
    {formatMonth(s.month)} · {money(used)} / {money(capValue)}
  </p>
  <Dash />

  <form bind:this={form} onsubmit={onSubmit}>
    <label>Name<input type="text" name="name" value={category.name} /></label>
    {#if showCap}
      <label>{capLabel}<input type="number" name="cap" step="0.01" value={capValue} /></label>
      <label
        >{defaultLabel}<input type="number" name="defaultCap" step="0.01" value={defaultCapValue} /></label
      >
      <p class="muted">
        {capLabel} is this Month's copy. {defaultLabel} is for later Months.
      </p>
    {/if}
    <Cmd label="Save" onclick={() => form.requestSubmit()} />
  </form>

  <Dash />
  {#if rows.length === 0}
    <p class="empty">No Transactions.</p>
  {:else}
    {#each rows as row (row.kind + ":" + row.id)}
      <TxLine {store} {row} />
    {/each}
  {/if}
  <Dash />
  <Cmd
    label="Add"
    onclick={() => store.openAdd(categoryPick(store.categoryId, store.categoryKind))}
  />

  {#if store.status}
    <p class="notice" role="status">{store.status}</p>
  {/if}
{/if}
