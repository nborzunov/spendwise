<script lang="ts">
  import Cmd from "../Cmd.svelte";
  import Dash from "../Dash.svelte";
  import OverlayTitle from "./OverlayTitle.svelte";
  import { defaultDate } from "../../lib/format";
  import { featureOn, pickEquals, type Pick } from "../../lib/ledger";
  import type { TicketStore } from "../../lib/store.svelte";

  let { store }: { store: TicketStore } = $props();

  store.ensurePick();

  let s = $derived(store.snapshot);
  let investmentsOn = $derived(featureOn(s, "investments"));
  let incomeOn = $derived(featureOn(s, "income"));

  let submitLabel = $derived(
    store.pick?.kind === "income"
      ? "Add Income"
      : store.pick?.kind === "investment"
        ? "Add Investment"
        : "Add Expense",
  );

  let form: HTMLFormElement;

  function choose(pick: Pick): void {
    store.pick = pick;
  }

  function onSubmit(event: SubmitEvent): void {
    event.preventDefault();
    const data = new FormData(form);
    void store.addTransaction({
      amount: Number(data.get("amount")),
      date: String(data.get("date") ?? ""),
      description: String(data.get("description") ?? ""),
    });
  }
</script>

<OverlayTitle {store} title="ADD" />

<Dash />
{#if s.categories.length === 0}
  <p class="empty">No Expense Categories.</p>
{:else}
  {#each s.categories as category (category.id)}
    <button
      type="button"
      class="line choice"
      aria-current={pickEquals(store.pick, { kind: "expense", id: category.id }) ? "true" : undefined}
      onclick={() => choose({ kind: "expense", id: category.id })}
    >
      <span>{category.name}</span><span>Expense</span>
    </button>
  {/each}
{/if}

{#if investmentsOn && s.investmentCategories.length > 0}
  <Dash />
  {#each s.investmentCategories as category (category.id)}
    <button
      type="button"
      class="line choice"
      aria-current={pickEquals(store.pick, { kind: "investment", id: category.id })
        ? "true"
        : undefined}
      onclick={() => choose({ kind: "investment", id: category.id })}
    >
      <span>{category.name}</span><span>Investment</span>
    </button>
  {/each}
{/if}

{#if incomeOn}
  <Dash />
  <button
    type="button"
    class="line choice"
    aria-current={pickEquals(store.pick, { kind: "income" }) ? "true" : undefined}
    onclick={() => choose({ kind: "income" })}
  >
    <span>Income</span><span></span>
  </button>
{/if}

<form bind:this={form} aria-label="Add Transaction" onsubmit={onSubmit}>
  <label>Amount<input type="number" name="amount" step="0.01" value="" /></label>
  <label
    >Date<input type="date" name="date" required value={defaultDate(s.month, store.user.timezone)} /></label
  >
  <label>Description<input type="text" name="description" value="" /></label>
  <div class="actions">
    <Cmd label={submitLabel} onclick={() => form.requestSubmit()} />
  </div>
</form>

{#if store.status}
  <p class="notice" role="status">{store.status}</p>
{/if}
