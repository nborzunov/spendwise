<script lang="ts">
  import Cmd from "../Cmd.svelte";
  import Dash from "../Dash.svelte";
  import OverlayTitle from "./OverlayTitle.svelte";
  import { featureOn } from "../../lib/ledger";
  import type { TicketStore } from "../../lib/store.svelte";

  let { store }: { store: TicketStore } = $props();

  let s = $derived(store.snapshot);
  let category = $derived(
    store.categoryKind === "investment"
      ? (s.investmentCategories.find((entry) => entry.id === store.categoryId) ??
        s.archivedInvestmentCategories.find((entry) => entry.id === store.categoryId))
      : (s.categories.find((entry) => entry.id === store.categoryId) ??
        s.archivedCategories.find((entry) => entry.id === store.categoryId)),
  );
  let capValue = $derived(
    store.categoryKind === "investment"
      ? (s.targets.find((entry) => entry.categoryId === store.categoryId)?.target ?? 0)
      : (s.limits.find((entry) => entry.categoryId === store.categoryId)?.limit ?? 0),
  );
  let defaultCapValue = $derived(
    category && "defaultTarget" in category ? category.defaultTarget : (category?.defaultLimit ?? 0),
  );

  // The labels follow the kind the User is choosing, not the one the Category still has,
  // so a Limit they are about to turn into a Target reads as a Target before they Save.
  let kind = $state(store.categoryKind);
  let investment = $derived(kind === "investment");
  let canChangeKind = $derived(featureOn(s, "investments"));
  let showCap = $derived(investment || featureOn(s, "limits"));
  let capLabel = $derived(investment ? "This Month's Target" : "This Month's Limit");
  let defaultLabel = $derived(investment ? "Default Target" : "Default Limit");

  let form: HTMLFormElement;

  function onSubmit(event: SubmitEvent): void {
    event.preventDefault();
    const data = new FormData(form);
    void store.saveCategory({
      name: String(data.get("name") ?? ""),
      cap: Number(data.get("cap") ?? 0),
      defaultCap: Number(data.get("defaultCap") ?? 0),
      kind,
    });
  }
</script>

<OverlayTitle {store} title="EDIT CATEGORY" />
<Dash />
{#if category}
  <form bind:this={form} aria-label="Edit Category" onsubmit={onSubmit}>
    <label>Name<input type="text" name="name" value={category.name} /></label>
    {#if canChangeKind}
      <p class="line">
        <span class="muted">Type</span>
        <span class="moves">
          <button
            type="button"
            class="choice"
            aria-current={investment ? undefined : "true"}
            onclick={() => (kind = "expense")}>Expense</button
          >
          <button
            type="button"
            class="choice"
            aria-current={investment ? "true" : undefined}
            onclick={() => (kind = "investment")}>Investment</button
          >
        </span>
      </p>
      {#if kind !== store.categoryKind}
        <p class="muted">
          Saving moves this Category's Transactions with it, and its {investment
            ? "Limits become Targets"
            : "Targets become Limits"}.
        </p>
      {/if}
    {/if}
    {#if showCap}
      <label>{capLabel}<input type="number" name="cap" step="0.01" value={capValue} /></label>
      <label
        >{defaultLabel}<input type="number" name="defaultCap" step="0.01" value={defaultCapValue} /></label
      >
      <p class="muted">
        {capLabel} is this Month's copy. {defaultLabel} is for later Months.
      </p>
    {/if}
    <div class="actions">
      <Cmd label="Save" onclick={() => form.requestSubmit()} />
      {#if category.archived}
        <Cmd label="Restore" onclick={() => store.setCategoryArchived(false)} />
      {:else}
        <Cmd label="Archive" onclick={() => store.setCategoryArchived(true)} />
      {/if}
    </div>
  </form>
{/if}
{#if store.status}
  <p class="notice" role="status">{store.status}</p>
{/if}
