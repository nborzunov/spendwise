<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";
  import Cmd from "../Cmd.svelte";
  import Dash from "../Dash.svelte";
  import OverlayTitle from "./OverlayTitle.svelte";
  import { kindLabel } from "../../lib/format";
  import { pickerWithCurrent } from "../../lib/ledger";
  import {
    expenseCategoriesQueryOptions,
    investmentCategoriesQueryOptions,
  } from "../../lib/queries";
  import type { TicketStore } from "../../lib/store.svelte";

  let { store }: { store: TicketStore } = $props();

  const expenseCategoriesQuery = createQuery(() => expenseCategoriesQueryOptions());
  const investmentCategoriesQuery = createQuery(() => investmentCategoriesQueryOptions());

  let row = $derived(store.editRow);
  let listed = $derived(
    row?.kind === "investment"
      ? pickerWithCurrent(investmentCategoriesQuery.data ?? [], row.categoryId)
      : row?.kind === "expense"
        ? pickerWithCurrent(expenseCategoriesQuery.data ?? [], row.categoryId)
        : [],
  );
  let choiceLabel = $derived(row?.kind === "investment" ? "Investment" : "Expense");
  let selectedId = $state(store.editRow?.categoryId ?? "");
  let form: HTMLFormElement;

  function onSubmit(event: SubmitEvent): void {
    event.preventDefault();
    const data = new FormData(form);
    void store.saveEdit({
      amount: Number(data.get("amount")),
      date: String(data.get("date") ?? ""),
      description: String(data.get("description") ?? ""),
      categoryId: row && row.kind !== "income" ? selectedId : undefined,
    });
  }
</script>

{#if !row}
  <OverlayTitle {store} title="EDIT" />
  <Dash />
  <p class="empty">That Transaction is gone.</p>
{:else}
  <OverlayTitle {store} title={`EDIT ${kindLabel(row.kind).toUpperCase()}`} />
  <Dash />
  {#each listed as category (category.id)}
    <button
      type="button"
      class="line choice"
      aria-current={selectedId === category.id ? "true" : undefined}
      onclick={() => (selectedId = category.id)}
    >
      <span>{category.name}</span><span>{choiceLabel}</span>
    </button>
  {/each}
  <form bind:this={form} aria-label="Edit Transaction" onsubmit={onSubmit}>
    <label>Amount<input type="number" name="amount" step="0.01" value={row.amount} /></label>
    <label>Date<input type="date" name="date" required value={row.date} /></label>
    <label>Description<input type="text" name="description" value={row.description} /></label>
    <div class="actions">
      <Cmd label="Save" onclick={() => form.requestSubmit()} />
      <Cmd label="Delete" onclick={() => store.deleteEdit()} />
    </div>
  </form>
  {#if store.status}
    <p class="notice" role="status">{store.status}</p>
  {/if}
{/if}
