<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";
  import Cmd from "../Cmd.svelte";
  import Dash from "../Dash.svelte";
  import OverlayTitle from "./OverlayTitle.svelte";
  import { defaultDate } from "../../lib/format";
  import { featureOn, liveCategories, pickEquals, type Pick } from "../../lib/ledger";
  import {
    expenseCategoriesQueryOptions,
    featuresQueryOptions,
    investmentCategoriesQueryOptions,
  } from "../../lib/queries";
  import type { TicketStore } from "../../lib/store.svelte";

  let { store }: { store: TicketStore } = $props();

  const expenseCategoriesQuery = createQuery(() => expenseCategoriesQueryOptions());
  const investmentCategoriesQuery = createQuery(() => investmentCategoriesQueryOptions());
  const featuresQuery = createQuery(() => featuresQueryOptions());

  store.ensurePick();

  let features = $derived(featuresQuery.data ?? []);
  let investmentsOn = $derived(featureOn(features, "investments"));
  let incomeOn = $derived(featureOn(features, "income"));
  let expenseCategories = $derived(liveCategories(expenseCategoriesQuery.data ?? []));
  let investmentCategories = $derived(liveCategories(investmentCategoriesQuery.data ?? []));

  let submitLabel = $derived(
    store.pick?.kind === "income"
      ? "Add Income"
      : store.pick?.kind === "investment"
        ? "Add Investment"
        : "Add Expense",
  );

  let form: HTMLFormElement;
  let amountDraft = "";
  let descriptionDraft = "";

  function captureFields(): void {
    if (!form) {
      return;
    }
    const data = new FormData(form);
    amountDraft = String(data.get("amount") ?? "");
    descriptionDraft = String(data.get("description") ?? "");
  }

  function restoreFields(): void {
    const amountInput = form?.elements.namedItem("amount");
    const descriptionInput = form?.elements.namedItem("description");
    if (amountInput instanceof HTMLInputElement) {
      amountInput.value = amountDraft;
    }
    if (descriptionInput instanceof HTMLInputElement) {
      descriptionInput.value = descriptionDraft;
    }
  }

  function choose(pick: Pick): void {
    store.pick = pick;
    restoreFields();
    queueMicrotask(restoreFields);
  }

  function onSubmit(event: SubmitEvent): void {
    event.preventDefault();
    const data = new FormData(form);
    const amountRaw = String(data.get("amount") ?? "") || amountDraft;
    const description = String(data.get("description") ?? "") || descriptionDraft;
    void store.addTransaction({
      amount: Number(amountRaw.trim().replace(",", ".")),
      date: String(data.get("date") ?? ""),
      description,
    });
  }
</script>

<OverlayTitle {store} title="ADD" />

<Dash />
{#if expenseCategories.length === 0}
  <p class="empty">No Expense Categories.</p>
{:else}
  {#each expenseCategories as category (category.id)}
    <button
      type="button"
      class="line choice"
      aria-current={pickEquals(store.pick, { kind: "expense", id: category.id }) ? "true" : undefined}
      onpointerdown={captureFields}
      onclick={() => choose({ kind: "expense", id: category.id })}
    >
      <span>{category.name}</span><span>Expense</span>
    </button>
  {/each}
{/if}

{#if investmentsOn && investmentCategories.length > 0}
  <Dash />
  {#each investmentCategories as category (category.id)}
    <button
      type="button"
      class="line choice"
      aria-current={pickEquals(store.pick, { kind: "investment", id: category.id })
        ? "true"
        : undefined}
      onpointerdown={captureFields}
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
    onpointerdown={captureFields}
    onclick={() => choose({ kind: "income" })}
  >
    <span>Income</span><span></span>
  </button>
{/if}

<form bind:this={form} aria-label="Add Transaction" onpointerdown={captureFields} onsubmit={onSubmit}>
  <label>Amount<input type="text" name="amount" inputmode="decimal" autocomplete="off" /></label>
  <label
    >Date<input type="date" name="date" required value={defaultDate(store.month, store.user.timezone)} /></label
  >
  <label>Description<input type="text" name="description" autocomplete="off" /></label>
  <div class="actions">
    <Cmd label={submitLabel} onclick={() => form.requestSubmit()} />
  </div>
</form>

{#if store.status}
  <p class="notice" role="status">{store.status}</p>
{/if}
