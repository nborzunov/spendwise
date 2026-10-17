<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";
  import Cmd from "../Cmd.svelte";
  import Dash from "../Dash.svelte";
  import OverlayTitle from "./OverlayTitle.svelte";
  import { recurrentIncomeQueryOptions } from "../../lib/queries";
  import type { TicketStore } from "../../lib/store.svelte";

  let { store }: { store: TicketStore } = $props();

  const recurrentQuery = createQuery(() => recurrentIncomeQueryOptions());
  let recurrent = $derived(recurrentQuery.data ?? null);
  let form: HTMLFormElement;

  function onSubmit(event: SubmitEvent): void {
    event.preventDefault();
    const data = new FormData(form);
    void store.saveRecurrent({
      amount: Number(data.get("amount")),
      description: String(data.get("description") ?? ""),
    });
  }
</script>

<OverlayTitle {store} title="RECURRENT INCOME" />
<Dash />
<form bind:this={form} aria-label="Recurrent Income" onsubmit={onSubmit}>
  <label
    >Amount<input type="number" name="amount" step="0.01" value={recurrent?.amount ?? ""} /></label
  >
  <label>Description<input type="text" name="description" value={recurrent?.description ?? ""} /></label>
  <div class="actions">
    <Cmd label="Save" onclick={() => form.requestSubmit()} />
    {#if recurrent}
      <Cmd label="Stop" onclick={() => store.stopRecurrent()} />
    {/if}
  </div>
</form>
{#if store.status}
  <p class="notice" role="status">{store.status}</p>
{/if}
